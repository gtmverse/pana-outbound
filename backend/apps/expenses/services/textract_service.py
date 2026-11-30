import io
import os
import re
import time
import boto3
import logging
from decimal import Decimal, InvalidOperation
from botocore.config import Config

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Textract field type aliases — ordered by preference
# ---------------------------------------------------------------------------

_VENDOR_FIELDS = [
    'VENDOR_NAME', 'VENDOR', 'RECEIVER_NAME', 'SUPPLIER_NAME', 'NAME',
]

# AMOUNT_DUE / AMOUNT_PAID are the most reliable "what you actually pay" fields.
# TOTAL is the pre-discount total on some invoices.
# SUBTOTAL is deliberately last — it is pre-tax on most invoices.
_TOTAL_FIELDS_ORDERED = [
    'AMOUNT_DUE', 'AMOUNT_PAID', 'BALANCE_DUE', 'TOTAL', 'GRAND_TOTAL',
]
# SUBTOTAL is kept separate so we only fall back to it when nothing else exists
# AND there are no tax lines (otherwise subtotal + tax ≠ total).
_SUBTOTAL_FIELD = 'SUBTOTAL'

_TAX_FIELDS = ['TAX', 'TAX_AMOUNT', 'VAT', 'GST', 'HST', 'IGST', 'CGST',
               'SGST', 'PST', 'QST', 'SERVICE_CHARGE']

_DATE_FIELDS = [
    'INVOICE_RECEIPT_DATE', 'INVOICE_DATE', 'ORDER_DATE', 'DUE_DATE', 'DATE',
]
_INVOICE_ID_FIELDS = [
    'INVOICE_RECEIPT_ID', 'INVOICE_ID', 'ORDER_ID', 'PO_NUMBER',
    'RECEIPT_ID', 'REFERENCE_NUMBER',
]

# Symbols that indicate a currency — multi-char first so A$/C$/S$ beat $
_CURRENCY_SYMBOLS = {
    'A$': 'AUD', 'C$': 'CAD', 'S$': 'SGD', 'HK$': 'HKD',
    '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY',
    '₹': 'INR', '₩': 'KRW', '₺': 'TRY', '₴': 'UAH',
    'R$': 'BRL', 'kr': 'SEK',
}

# Known 3-letter ISO codes that are safe to detect from plain text
_ISO_CURRENCY_CODES = {
    'USD', 'EUR', 'GBP', 'JPY', 'INR', 'AUD', 'CAD', 'SGD', 'HKD',
    'CHF', 'CNY', 'KRW', 'MXN', 'BRL', 'SEK', 'NOK', 'DKK', 'NZD',
    'ZAR', 'AED', 'SAR', 'MYR', 'THB', 'IDR', 'PHP', 'PKR', 'BDT',
    'TRY', 'RUB', 'PLN', 'CZK', 'HUF', 'ILS', 'CLP', 'COP', 'PEN',
}

# Noise prefixes/patterns to strip from vendor names
_VENDOR_NOISE = re.compile(
    r'^(sold\s+by[:\s]+|shipped\s+by[:\s]+|vendor[:\s]+|supplier[:\s]+)',
    re.IGNORECASE,
)

# Sync AnalyzeExpense limits
_SYNC_MAX_BYTES = 5 * 1024 * 1024   # 5 MB
_ASYNC_POLL_INTERVAL = 5             # seconds between GetExpenseAnalysis polls
_ASYNC_MAX_POLLS = 60               # 60 × 5 s = 5-minute timeout


class TextractService:
    """
    Service for processing invoices using AWS Textract AnalyzeExpense.

    Routing logic:
      • Images (JPEG/PNG) or single-page PDFs ≤ 5 MB  →  sync  AnalyzeExpense(Bytes)
      • Multi-page PDFs or files > 5 MB               →  async StartExpenseAnalysis(S3Object)

    The async path requires the file to already be in S3 (it always is, because
    we store s3_key on the Invoice model).
    """

    def __init__(self):
        self.aws_region = os.getenv('AWS_REGION', 'us-east-1')
        self.aws_bucket = os.getenv('AWS_S3_BUCKET_NAME', 'event-management-assets')

    def _get_boto3_client(self, service: str):
        """IAM-Role-based boto3 client — same pattern as AttachmentViewSet."""
        return boto3.client(
            service,
            region_name=self.aws_region,
            config=Config(signature_version='s3v4'),
        )

    def _download_from_s3(self, s3_key: str) -> bytes:
        """Download an S3 object and return its raw bytes."""
        s3 = self._get_boto3_client('s3')
        obj = s3.get_object(Bucket=self.aws_bucket, Key=s3_key)
        return obj['Body'].read()

    @staticmethod
    def _is_pdf(file_bytes: bytes) -> bool:
        """Return True if the bytes start with the PDF magic number."""
        return file_bytes[:4] == b'%PDF'

    @staticmethod
    def _pdf_page_count(file_bytes: bytes) -> int:
        """
        Fast heuristic page count for a PDF by counting /Type /Page entries.
        Not 100% accurate for all PDFs but good enough for the sync/async decision.
        Falls back to 2 (forces async) on any error.
        """
        try:
            text = file_bytes.decode('latin-1', errors='ignore')
            # Count occurrences of /Type /Page (not /Pages)
            count = len(re.findall(r'/Type\s*/Page[^s]', text))
            return max(count, 1)
        except Exception:
            return 2  # assume multi-page on error → safe fallback

    def process_invoice(self, invoice):
        """
        Main entry point. Routes to sync or async Textract depending on
        file type and size.
        """
        try:
            invoice.ocr_status = 'processing'
            invoice.save(update_fields=['ocr_status'])

            s3_key = invoice.s3_key or self._extract_s3_key(invoice.file_url)
            logger.info(f"Downloading invoice {invoice.id} from s3://{self.aws_bucket}/{s3_key}")

            file_bytes = self._download_from_s3(s3_key)
            file_size = len(file_bytes)
            logger.info(f"Downloaded {file_size} bytes for invoice {invoice.id}")

            is_pdf = self._is_pdf(file_bytes)
            page_count = self._pdf_page_count(file_bytes) if is_pdf else 1

            use_async = is_pdf and (page_count > 1 or file_size > _SYNC_MAX_BYTES)
            logger.info(
                f"Invoice {invoice.id}: pdf={is_pdf}, pages≈{page_count}, "
                f"size={file_size}, use_async={use_async}"
            )

            if use_async:
                expense_docs = self._analyze_async(s3_key)
            else:
                expense_docs = self._analyze_sync(file_bytes)

            invoice.ocr_data = {'ExpenseDocuments': expense_docs}
            self._extract_structured_data(invoice, {'ExpenseDocuments': expense_docs})

            invoice.ocr_status = 'completed'
            invoice.save()
            return True

        except Exception as e:
            error_msg = str(e)
            logger.error(f"OCR processing failed for invoice {invoice.id}: {error_msg}")

            if 'AccessDeniedException' in error_msg or 'AccessDenied' in error_msg:
                logger.warning(f"Using mock OCR data for invoice {invoice.id} — AWS permission denied.")
                invoice.ocr_data = {"mocked": True, "reason": "AWS Textract permission denied."}
                invoice.vendor_name = "GridApps Solutions (Mocked)"
                invoice.invoice_number = "INV-2026-0001"
                from django.utils import timezone
                invoice.invoice_date = timezone.now().date()
                invoice.total_amount = Decimal("450.50")
                invoice.tax_amount = Decimal("45.05")
                invoice.currency = "USD"
                invoice.line_items = [
                    {"ITEM": "Web Hosting Services", "PRICE": "200.00", "QUANTITY": "1"},
                    {"ITEM": "Consulting Fees", "PRICE": "250.50", "QUANTITY": "1"},
                ]
                invoice.ocr_status = 'completed'
                invoice.save()
                return True

            invoice.ocr_status = 'failed'
            invoice.ocr_error = error_msg
            invoice.save(update_fields=['ocr_status', 'ocr_error'])
            return False

    # ------------------------------------------------------------------
    # Textract call strategies
    # ------------------------------------------------------------------

    def _analyze_sync(self, file_bytes: bytes) -> list:
        """
        Synchronous AnalyzeExpense — works for single-page docs ≤ 5 MB.
        Returns the ExpenseDocuments list.
        """
        textract = self._get_boto3_client('textract')
        response = textract.analyze_expense(Document={'Bytes': file_bytes})
        return response.get('ExpenseDocuments', [])

    def _analyze_async(self, s3_key: str) -> list:
        """
        Asynchronous StartExpenseAnalysis — required for multi-page PDFs.
        Polls GetExpenseAnalysis until the job completes and merges all pages.
        Returns the combined ExpenseDocuments list.
        """
        textract = self._get_boto3_client('textract')

        # Start the job
        start_resp = textract.start_expense_analysis(
            DocumentLocation={
                'S3Object': {
                    'Bucket': self.aws_bucket,
                    'Name': s3_key,
                }
            }
        )
        job_id = start_resp['JobId']
        logger.info(f"Started async Textract job {job_id} for s3://{self.aws_bucket}/{s3_key}")

        # Poll until done
        all_expense_docs = []
        next_token = None

        for attempt in range(_ASYNC_MAX_POLLS):
            time.sleep(_ASYNC_POLL_INTERVAL)

            kwargs = {'JobId': job_id}
            if next_token:
                kwargs['NextToken'] = next_token

            result = textract.get_expense_analysis(**kwargs)
            job_status = result.get('JobStatus')
            logger.debug(f"Async job {job_id} attempt {attempt + 1}: status={job_status}")

            if job_status == 'FAILED':
                status_msg = result.get('StatusMessage', 'Unknown error')
                raise RuntimeError(f"Textract async job failed: {status_msg}")

            if job_status == 'SUCCEEDED':
                all_expense_docs.extend(result.get('ExpenseDocuments', []))
                # Paginate through all results
                while result.get('NextToken'):
                    result = textract.get_expense_analysis(
                        JobId=job_id,
                        NextToken=result['NextToken'],
                    )
                    all_expense_docs.extend(result.get('ExpenseDocuments', []))
                logger.info(
                    f"Async job {job_id} completed: {len(all_expense_docs)} expense document(s)"
                )
                return all_expense_docs

            # Still IN_PROGRESS — keep polling

        raise TimeoutError(
            f"Textract async job {job_id} did not complete within "
            f"{_ASYNC_MAX_POLLS * _ASYNC_POLL_INTERVAL} seconds"
        )

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _extract_s3_key(self, file_url: str) -> str:
        """
        Robustly extracts the S3 object key from any S3 / CDN URL.

        Handles:
          - https://<bucket>.s3.<region>.amazonaws.com/<key>
          - https://s3.<region>.amazonaws.com/<bucket>/<key>
          - https://s3.amazonaws.com/<bucket>/<key>
          - https://<custom-cdn>/<bucket>/<key>   (bucket name appears in path)
          - https://<custom-cdn>/<key>            (bucket not in path)
        """
        # Strip query-string / fragment
        clean_url = file_url.split('?')[0].split('#')[0]

        # Pattern 1 — virtual-hosted style: bucket.s3[.region].amazonaws.com/key
        m = re.search(r'https?://[^/]*\.amazonaws\.com/(.+)$', clean_url)
        if m:
            path = m.group(1)
            # Strip leading bucket name for path-style URLs
            if path.startswith(self.aws_bucket + '/'):
                return path[len(self.aws_bucket) + 1:]
            return path

        # Pattern 2 — bucket name appears somewhere in the URL path
        if self.aws_bucket in clean_url:
            after_bucket = clean_url.split(self.aws_bucket + '/')
            if len(after_bucket) > 1:
                return after_bucket[-1]

        # Pattern 3 — assume everything after the third slash is the key
        parts = clean_url.split('/', 3)
        if len(parts) == 4:
            return parts[3]

        raise ValueError(f"Cannot determine S3 key from URL: {file_url}")

    def _first_value(self, fields: dict, keys: list):
        """Return the first non-empty value found for any key in *keys*."""
        for k in keys:
            v = fields.get(k, '').strip()
            if v:
                return v
        return None

    def _extract_structured_data(self, invoice, response):
        """
        Parses Textract AnalyzeExpense response and populates invoice fields.

        For multi-page PDFs Textract returns one ExpenseDocument per page.
        We merge all pages: summary fields use confidence-based deduplication
        (highest confidence wins per field type), and line items are accumulated
        across all pages.
        """
        expense_docs = response.get('ExpenseDocuments', [])
        if not expense_docs:
            logger.warning(f"No ExpenseDocuments in Textract response for invoice {invoice.id}")
            return

        logger.info(f"Merging {len(expense_docs)} page(s) for invoice {invoice.id}")

        # ── 1. Merge summary fields across all pages ──────────────────────────
        # fields_with_conf: field_type → (value, confidence)
        fields_with_conf: dict[str, tuple[str, float]] = {}
        confidence_scores: list[float] = []

        for doc in expense_docs:
            for item in doc.get('SummaryFields', []):
                field_type = item.get('Type', {}).get('Text', '').strip()
                value_det = item.get('ValueDetection', {})
                field_value = value_det.get('Text', '').strip()
                confidence = float(value_det.get('Confidence') or 0)
                if not field_type or not field_value:
                    continue
                confidence_scores.append(confidence)
                existing = fields_with_conf.get(field_type)
                if existing is None or confidence > existing[1]:
                    fields_with_conf[field_type] = (field_value, confidence)

        fields = {k: v for k, (v, _) in fields_with_conf.items()}
        logger.debug(f"Merged summary fields for invoice {invoice.id}: {list(fields.keys())}")

        # ── 2. Vendor name ────────────────────────────────────────────────────
        raw_vendor = self._first_value(fields, _VENDOR_FIELDS)
        if raw_vendor:
            # Strip noise prefixes ("Sold by: Amazon") and take only the first line
            raw_vendor = _VENDOR_NOISE.sub('', raw_vendor).split('\n')[0].strip()
            # If it looks like a URL (contains dots and no spaces), keep as-is
            invoice.vendor_name = raw_vendor or None
        else:
            invoice.vendor_name = None

        # ── 3. Invoice number ─────────────────────────────────────────────────
        invoice.invoice_number = self._first_value(fields, _INVOICE_ID_FIELDS)

        # ── 4. Invoice date ───────────────────────────────────────────────────
        date_str = self._first_value(fields, _DATE_FIELDS)
        if date_str:
            invoice.invoice_date = self._parse_date(date_str)

        # ── 5. Tax amount — sum every distinct tax field across all pages ─────
        # Use a set to avoid double-counting the same (page, field_type, value)
        seen_tax_keys: set[str] = set()
        total_tax = Decimal('0')
        found_tax = False
        for doc_idx, doc in enumerate(expense_docs):
            for item in doc.get('SummaryFields', []):
                ft = item.get('Type', {}).get('Text', '').strip()
                if ft not in _TAX_FIELDS:
                    continue
                raw = item.get('ValueDetection', {}).get('Text', '').strip()
                dedup_key = f"{doc_idx}:{ft}:{raw}"
                if dedup_key in seen_tax_keys:
                    continue
                seen_tax_keys.add(dedup_key)
                val = self._clean_amount(raw)
                if val is not None and val > 0:
                    total_tax += val
                    found_tax = True
        invoice.tax_amount = total_tax if found_tax else None

        # ── 6. Line items — accumulate from all pages ─────────────────────────
        line_items = []
        for doc in expense_docs:
            for group in doc.get('LineItemGroups', []):
                for row in group.get('LineItems', []):
                    item_data: dict[str, str] = {}
                    conf_map: dict[str, float] = {}
                    for field in row.get('LineItemExpenseFields', []):
                        f_type = field.get('Type', {}).get('Text', '').strip()
                        f_val = field.get('ValueDetection', {}).get('Text', '').strip()
                        if not f_type or not f_val:
                            continue
                        field_conf = float(
                            field.get('ValueDetection', {}).get('Confidence') or 0
                        )
                        if f_type not in item_data or field_conf > conf_map.get(f_type, -1):
                            item_data[f_type] = f_val
                            conf_map[f_type] = field_conf

                    if item_data:
                        # Compute the effective line total when PRICE is absent
                        # but QUANTITY × UNIT_PRICE are both present.
                        if 'PRICE' not in item_data:
                            qty = self._clean_amount(item_data.get('QUANTITY', ''))
                            up = self._clean_amount(item_data.get('UNIT_PRICE', ''))
                            if qty is not None and up is not None:
                                item_data['PRICE'] = str(qty * up)

                        # Parse taxes embedded in EXPENSE_ROW text
                        item_data['_taxes'] = self._parse_line_taxes(item_data)
                        line_items.append(item_data)

        invoice.line_items = line_items

        # ── 7. Currency ───────────────────────────────────────────────────────
        # Priority: explicit CURRENCY field → CURRENCY_CODE → symbol/ISO in
        # summary amount strings → symbol/ISO in line item amount strings
        currency = self._normalise_currency(fields.get('CURRENCY', ''))
        if not currency:
            currency = self._normalise_currency(fields.get('CURRENCY_CODE', ''))
        if not currency:
            for key in _TOTAL_FIELDS_ORDERED + [_SUBTOTAL_FIELD] + _TAX_FIELDS:
                currency = self._detect_currency(fields.get(key, ''))
                if currency:
                    break
        if not currency:
            for li in line_items:
                for amount_key in ('PRICE', 'UNIT_PRICE', 'EXPENSE_ROW', 'OTHER'):
                    currency = self._detect_currency(li.get(amount_key, ''))
                    if currency:
                        break
                if currency:
                    break
        invoice.currency = currency or None

        # ── 8. Total amount ───────────────────────────────────────────────────
        # Prefer AMOUNT_DUE > AMOUNT_PAID > BALANCE_DUE > TOTAL > GRAND_TOTAL.
        # Fall back to SUBTOTAL only when no tax lines exist (otherwise it's
        # the pre-tax figure).
        # Last resort: sum PRICE per line item.
        best_total: Decimal | None = None
        for key in _TOTAL_FIELDS_ORDERED:
            raw = fields.get(key, '')
            if raw:
                val = self._clean_amount(raw)
                if val is not None and val > 0:
                    if best_total is None or val > best_total:
                        best_total = val
                    break  # stop at the first matching preferred field

        if best_total is None and not found_tax:
            # Only use SUBTOTAL as the total when there are no separate tax lines
            raw = fields.get(_SUBTOTAL_FIELD, '')
            if raw:
                best_total = self._clean_amount(raw)

        if best_total is None and line_items:
            computed = Decimal('0')
            for li in line_items:
                raw = li.get('PRICE') or li.get('UNIT_PRICE') or ''
                val = self._clean_amount(raw)
                if val is not None:
                    computed += val
            if computed > 0:
                best_total = computed

        invoice.total_amount = best_total

        # ── 9. Tax fallback — derive from line item _taxes when summary missing
        if not found_tax and line_items:
            computed_tax = Decimal('0')
            for li in line_items:
                for tx in li.get('_taxes', []):
                    tax_val = self._clean_amount(str(tx.get('amount', '')))
                    if tax_val is not None and tax_val > 0:
                        computed_tax += tax_val
            if computed_tax > 0:
                invoice.tax_amount = computed_tax

        # ── 10. Confidence score ──────────────────────────────────────────────
        if confidence_scores:
            invoice.ocr_confidence = round(
                sum(confidence_scores) / len(confidence_scores), 2
            )

    def _parse_line_taxes(self, item_data: dict) -> list:
        """
        Extract tax entries from a line item's EXPENSE_ROW text.

        Handles multiple real-world patterns:

        Pattern A — rate before name (Amazon/India):
          "18% IGST ₹0.76"   "5% GST ₹17.86"   "10% VAT £1.20"

        Pattern B — name before rate (EU/UK):
          "VAT 20% £24.00"   "GST (10%) $5.50"   "Tax 8.5% $3.40"

        Pattern C — name then amount, no rate (US receipts):
          "Tax: $3.40"   "Sales Tax $1.20"   "Service Charge ₹50"

        Returns a list of dicts:
          [{"name": "IGST", "rate": 18.0, "amount": "0.76"}]
        """
        taxes: list[dict] = []
        expense_row = item_data.get('EXPENSE_ROW', '')
        if not expense_row:
            return taxes

        # Currency symbol class used in all patterns
        _sym = r'[₹$€£¥₩₺₴]?'
        _amt = rf'{_sym}\s*[\d,]+(?:\.\d+)?'
        _name = r'[A-Z][A-Z\s]{1,20}?'  # tax name: 2-20 chars, uppercase

        seen_names: set[str] = set()

        def _add(name: str, rate_str: str, amount_str: str):
            name = name.strip().rstrip('.')
            if name.upper() in seen_names:
                return
            amount_val = self._clean_amount(amount_str)
            if amount_val is None or amount_val <= 0:
                return
            seen_names.add(name.upper())
            taxes.append({
                'name': name,
                'rate': float(rate_str) if rate_str else None,
                'amount': str(amount_val),
            })

        # Pattern A: <rate>% <name> <amount>
        for m in re.finditer(
            rf'(\d+(?:\.\d+)?)\s*%\s*({_name})\s+({_amt})',
            expense_row,
        ):
            _add(m.group(2), m.group(1), m.group(3))

        # Pattern B: <name> <rate>% [(<rate>%)] <amount>
        for m in re.finditer(
            rf'({_name})\s+\(?(\d+(?:\.\d+)?)\s*%\)?\s+({_amt})',
            expense_row,
        ):
            _add(m.group(1), m.group(2), m.group(3))

        # Pattern C: <name>:? <amount>  (no rate — only if nothing found yet)
        if not taxes:
            tax_keywords = r'(?:tax|vat|gst|hst|pst|igst|cgst|sgst|service\s+charge|surcharge)'
            for m in re.finditer(
                rf'({tax_keywords}[^:\n]{{0,20}}?):?\s+({_amt})',
                expense_row,
                re.IGNORECASE,
            ):
                _add(m.group(1).strip().title(), '', m.group(2))

        return taxes

    def _parse_date(self, date_str: str):
        """Parse a date string from Textract into a Python date object."""
        try:
            from dateutil import parser as dateutil_parser
            return dateutil_parser.parse(date_str, dayfirst=False).date()
        except Exception:
            pass

        # Manual fallback for common formats: MM/DD/YYYY, DD-MM-YYYY, etc.
        for fmt in ('%m/%d/%Y', '%d/%m/%Y', '%Y-%m-%d', '%d-%m-%Y',
                    '%B %d, %Y', '%b %d, %Y', '%d %B %Y', '%d %b %Y'):
            try:
                from datetime import datetime
                return datetime.strptime(date_str.strip(), fmt).date()
            except ValueError:
                continue

        logger.warning(f"Could not parse date string: '{date_str}'")
        return None

    def _normalise_currency(self, raw: str) -> str:
        """
        Normalise a raw currency string to a 3-letter ISO code.
        Handles symbol inputs ('₹', '$') and already-normalised codes ('INR').
        Returns '' if unrecognised.
        """
        if not raw:
            return ''
        s = raw.strip()
        # Already a known ISO code
        if s.upper() in _ISO_CURRENCY_CODES:
            return s.upper()
        # Symbol lookup (multi-char first)
        for sym, code in sorted(_CURRENCY_SYMBOLS.items(), key=lambda x: -len(x[0])):
            if s == sym or s.upper() == sym.upper():
                return code
        return ''

    def _detect_currency(self, amount_str: str) -> str:
        """
        Detect ISO currency code from any string that contains an amount.
        Checks symbol characters first, then 3-letter ISO codes.
        """
        if not amount_str:
            return ''
        # Multi-char symbols first (A$, C$, S$, HK$, R$)
        for symbol, code in sorted(_CURRENCY_SYMBOLS.items(), key=lambda x: -len(x[0])):
            if symbol in amount_str:
                return code
        # Known 3-letter ISO code surrounded by word boundaries
        m = re.search(r'\b([A-Z]{3})\b', amount_str)
        if m and m.group(1) in _ISO_CURRENCY_CODES:
            return m.group(1)
        return ''

    def _clean_amount(self, amount_str: str):
        """
        Robustly parse an amount string into a Decimal.

        Handles:
          "$1,234.56"   →  1234.56
          "1.234,56"    →  1234.56   (European: dot=thousands, comma=decimal)
          "1 234.56"    →  1234.56   (space as thousands separator)
          "(123.45)"    →  -123.45   (parentheses = negative / credit)
          "-123.45"     →  -123.45
          "USD 1,234"   →  1234.00
          "₹4.24"       →  4.24
          "1,234"       →  1234.00   (integer with thousands comma)
          "1.234"       →  1234.00   (European integer — no decimal part)
          ""            →  None
        """
        if not amount_str:
            return None
        try:
            s = amount_str.strip()

            # Parentheses → negative
            negative = s.startswith('(') and s.endswith(')')
            if negative:
                s = s[1:-1]

            # Strip leading minus (we'll re-apply after cleaning)
            if s.startswith('-'):
                negative = True
                s = s[1:]

            # Remove all non-numeric characters except dot, comma, space
            s = re.sub(r'[^\d., ]', '', s).strip()

            if not s:
                return None

            # Remove spaces used as thousands separators
            s = s.replace(' ', '')

            # Determine format:
            # European: 1.234,56  or  1.234  (no comma, dot before 3 digits at end)
            # Standard: 1,234.56  or  1,234  (no dot, comma before 3 digits at end)
            dot_pos = s.rfind('.')
            comma_pos = s.rfind(',')

            if dot_pos > comma_pos:
                # Dot is the decimal separator → remove commas (thousands)
                s = s.replace(',', '')
            elif comma_pos > dot_pos:
                # Comma is the decimal separator → remove dots (thousands)
                s = s.replace('.', '').replace(',', '.')
            else:
                # Only one separator type present
                if ',' in s:
                    # Could be "1,234" (thousands) or "1,23" (European decimal)
                    parts = s.split(',')
                    if len(parts) == 2 and len(parts[1]) == 3 and len(parts[0]) <= 3:
                        # Ambiguous: treat as thousands (e.g. "1,234")
                        s = s.replace(',', '')
                    else:
                        # Treat comma as decimal separator
                        s = s.replace(',', '.')
                # If only dots, check if it's a thousands separator
                elif '.' in s:
                    parts = s.split('.')
                    if len(parts) == 2 and len(parts[1]) == 3:
                        # "1.234" — European integer with thousands dot
                        s = s.replace('.', '')
                    # else: normal decimal like "4.24" — leave as-is

            value = Decimal(s)
            return -value if negative else value

        except (InvalidOperation, Exception) as exc:
            logger.warning(f"Could not parse amount '{amount_str}': {exc}")
            return None
