"""Soniox tokens (live and async) -> text and words in the shape our segments store. No network."""
from collections import Counter


def speaker_of(token):
    """The token's speaker label as a string ("1", "2"…), '' without diarization."""
    return str(token['speaker']) if token.get('speaker') is not None else ''


def is_control(token):
    """<end> / <fin> markers (endpoint detection, finalize) carry no speech."""
    text = token.get('text') or ''
    return text.startswith('<') and text.endswith('>')


def tokens_text(tokens):
    """Soniox token texts carry their own spacing ("Hel", "lo", " world")."""
    return ''.join(t.get('text') or '' for t in tokens if not is_control(t)).strip()


def words_from_tokens(tokens):
    """
    Tokens are word pieces; a piece starting with a space begins a new word. Returns words in the
    shape segments already store: text, start, end (ms), speaker, confidence (lowest piece).
    """
    words = []
    for token in tokens:
        if is_control(token):
            continue
        text = token.get('text') or ''
        speaker = speaker_of(token) or None
        if not words or text[:1].isspace() or speaker != words[-1]['speaker']:
            if not text.strip():
                continue
            words.append({'text': text.strip(), 'start': token.get('start_ms'), 'end': token.get('end_ms'),
                          'speaker': speaker, 'confidence': token.get('confidence')})
        else:
            word = words[-1]
            word['text'] += text.strip()
            word['end'] = token.get('end_ms', word['end'])
            confidences = [c for c in (word['confidence'], token.get('confidence')) if c is not None]
            word['confidence'] = min(confidences) if confidences else None
    return words


def dominant_language(tokens):
    """The language most of the text is in ('' when Soniox gave none)."""
    counts = Counter()
    for token in tokens:
        if token.get('language') and not is_control(token):
            counts[token['language']] += len((token.get('text') or '').strip())
    return counts.most_common(1)[0][0] if counts else ''
