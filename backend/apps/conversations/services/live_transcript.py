"""Turn bookkeeping for one live Soniox session: speaker names and partial/final turns."""
from apps.conversations.services.soniox_tokens import is_control, speaker_of, tokens_text, words_from_tokens


class SpeakerNames:
    """
    Maps Soniox speaker labels ("1", "2"…) to our names in the order first heard: "Person 1", "Person 2"… A label
    keeps its name for the whole conversation. Nobody is assumed to be the staff member.
    """

    def __init__(self, names=None):
        self.names = dict(names or {})

    def _next_name(self):
        return f'Person {len(self.names) + 1}'

    def peek(self, label):
        """The name for `label` without claiming one (used for partial turns)."""
        return self.names.get(label) or self._next_name()

    def assign(self, label):
        if label not in self.names:
            self.names[label] = self._next_name()
        return self.names[label]


# A pause this long after the end of a sentence starts a new turn even when the same voice goes on,
# so one speaker's monologue doesn't become one endless bubble.
PAUSE_SPLIT_MS = 2000
SENTENCE_ENDS = ('.', '?', '!', '।')


class SonioxLiveTranscript:
    """
    Soniox real-time tokens -> the "transcript" updates for the phone and the live segments.

    Final tokens arrive once and never change; non-final tokens are re-sent on every response and
    replace the previous ones. A turn is a run of final tokens from one speaker (or split at a pause
    after a sentence). The open (last) turn is shown with the non-final tokens appended, final: false;
    a final token from another speaker closes it (final: true) and opens the next turn_order. A
    speaker that changes before its tokens are final is just a new "transcript" update for that same
    turn. Final turns never change, so this never produces a "revision".
    """

    def __init__(self):
        self.speakers = SpeakerNames()
        self.turns = []  # {'order', 'label', 'tokens', 'closed'}
        self.pending = []
        self._sent = {}  # turn_order -> (speaker, text, final) last sent to the phone

    def apply_response(self, message):
        """One Soniox response -> the updates to send (possibly none)."""
        updates = []
        pending = []
        for token in message.get('tokens') or []:
            if is_control(token):
                continue
            if token.get('is_final'):
                updates += self._add_final(token)
            else:
                pending.append(token)
        self.pending = pending
        return updates + self._open_update()

    def finish(self):
        """The stream has ended: keep any leftover non-final words and close the last turn."""
        updates = []
        for token in self.pending:
            updates += self._add_final(token)
        self.pending = []
        open_turn = self._open_turn()
        if open_turn:
            updates += self._close(open_turn)
        return updates

    def _open_turn(self):
        return self.turns[-1] if self.turns and not self.turns[-1]['closed'] else None

    def _starts_new_turn(self, turn, token, label):
        if label and turn['label'] and label != turn['label']:
            return True
        last = turn['tokens'][-1]
        text = token.get('text') or ''
        gap = (token.get('start_ms') or 0) - (last.get('end_ms') or 0)
        return (text[:1].isspace() and gap >= PAUSE_SPLIT_MS
                and (last.get('text') or '').rstrip().endswith(SENTENCE_ENDS))

    def _add_final(self, token):
        updates = []
        label = speaker_of(token)
        turn = self._open_turn()
        if turn and self._starts_new_turn(turn, token, label):
            updates += self._close(turn)
            turn = None
        if turn is None:
            turn = {'order': len(self.turns), 'label': '', 'tokens': [], 'closed': False}
            self.turns.append(turn)
        if label:
            self.speakers.assign(label)  # names follow the order voices are first heard
            turn['label'] = turn['label'] or label
        turn['tokens'].append(token)
        return updates

    def _close(self, turn):
        turn['closed'] = True
        return self._update(turn['order'], self._speaker(turn['label']), tokens_text(turn['tokens']), True)

    def _speaker(self, label):
        return self.speakers.names.get(label) if label else None

    def _open_update(self):
        turn = self._open_turn()
        final_tokens = turn['tokens'] if turn else []
        text = tokens_text(final_tokens + self.pending)
        if not text:
            return []
        if turn and turn['label']:
            speaker = self._speaker(turn['label'])
        else:
            label = next((speaker_of(t) for t in self.pending if speaker_of(t)), '')
            speaker = self.speakers.peek(label) if label else None
        order = turn['order'] if turn else len(self.turns)
        return self._update(order, speaker, text, False)

    def _update(self, order, speaker, text, final):
        if not text or self._sent.get(order) == (speaker, text, final):
            return []
        self._sent[order] = (speaker, text, final)
        return [{'type': 'update', 'kind': 'transcript', 'turn_order': order, 'speaker': speaker,
                 'text': text, 'final': final}]

    def segments(self):
        """Turns with text, in order, as ConversationSegment field dicts numbered 0, 1, 2…"""
        rows = []
        for turn in self.turns:
            text = tokens_text(turn['tokens'])
            if not text:
                continue
            tokens = [t for t in turn['tokens'] if not is_control(t)]
            rows.append({
                'order': len(rows),
                'speaker_label': turn['label'],
                'speaker': self._speaker(turn['label']) or '',
                'text': text,
                'start_ms': tokens[0].get('start_ms'),
                'end_ms': tokens[-1].get('end_ms'),
                'words': words_from_tokens(tokens),
            })
        return rows
