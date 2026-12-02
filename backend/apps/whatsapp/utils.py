import re
import datetime

def _default_country_code() -> str:
    from common.phone import default_country_code
    return default_country_code()


def mask_phone(phone: str | None) -> str:
    """A phone number safe to write to a log.

    Every send used to log the recipient's number in full, and those logs ship
    to Axiom — a third party — turning the log stream into a searchable list of
    every contact on the platform. Under GDPR and India's DPDP a
    phone number is personal data wherever it is written, not only in the
    database.

    Keeps the country code and the last two digits so a support question ("did
    anything go out to this number?") can still be answered by searching, while
    the log on its own identifies nobody. The full number stays in
    WhatsAppMessageLog, which is where it belongs and where access is controlled.
    """
    digits = re.sub(r'[^\d]', '', str(phone or ''))
    if not digits:
        return '<none>'
    if len(digits) <= 4:
        # Too short to mask meaningfully, and too short to be a real number.
        return '*' * len(digits)
    return f'{digits[:4]}{"*" * (len(digits) - 6)}{digits[-2:]}'


def format_phone_for_whatsapp(phone: str | None) -> str | None:
    """
    Validates and formats a phone number for WhatsApp.
    Returns None if invalid.

    The normalization itself lives in common.phone, shared with the CRM pushes
    so every channel agrees on what a stored number means. WhatsApp wants the
    digits without the leading '+'.
    """
    from common.phone import normalize_phone_digits

    return normalize_phone_digits(phone)


def phone_match_variants(phone: str | None) -> list[str]:
    """
    Every stored form the same number might appear as, for lookups against rows
    saved before normalization existed ('7550170459', '+91 77082 72266',
    '917708272266' are all the same person).
    """
    if not phone:
        return []

    raw = str(phone).strip()
    digits = re.sub(r'[^\d]', '', raw)
    variants = {raw}

    if digits:
        cc = _default_country_code()
        national = digits[len(cc):] if digits.startswith(cc) else digits
        for form in (digits, national, cc + national):
            if form:
                variants.add(form)
                variants.add('+' + form)

    return [v for v in variants if v]

def compute_step_send_time(step, from_time):
    """When a step should fire: its delay counted forward from ``from_time``."""
    delay = datetime.timedelta(
        days=step.delay_days or 0,
        hours=step.delay_hours or 0,
        minutes=step.delay_minutes or 0,
    )
    return from_time + delay


#: Lead attributes a step may pull into a template variable.
LEAD_VARIABLE_FIELDS = (
    'first_name', 'last_name', 'display_name', 'company', 'job_title',
    'email', 'city', 'state', 'country', 'website',
)


def resolve_template_variables(specs, lead) -> list[str]:
    """Turn a step's variable specs into the strings Meta substitutes.

    Each spec is a lead field name from LEAD_VARIABLE_FIELDS, or a literal
    prefixed with "text:". Meta rejects an empty parameter, so a blank value
    falls back to a single space-free placeholder.
    """
    values = []
    for spec in specs or []:
        spec = str(spec or '')
        if spec.startswith('text:'):
            value = spec[len('text:'):]
        elif spec in LEAD_VARIABLE_FIELDS:
            value = getattr(lead, spec, '') or ''
            if not value and spec == 'first_name':
                value = 'there'
        else:
            value = spec
        values.append(str(value).strip() or '-')
    return values
