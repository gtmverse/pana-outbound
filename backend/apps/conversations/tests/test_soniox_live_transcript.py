"""Soniox real-time tokens -> our "transcript" updates and segments (no network)."""
from apps.conversations.services.live_transcript import PAUSE_SPLIT_MS, SonioxLiveTranscript
from apps.conversations.services.soniox_tokens import dominant_language, tokens_text, words_from_tokens


def tok(text, speaker='1', final=True, start=0, end=None, **extra):
    return {'text': text, 'speaker': speaker, 'is_final': final, 'start_ms': start,
            'end_ms': start + 200 if end is None else end, 'confidence': 0.9, **extra}


def update(order, speaker, text, final):
    return {'type': 'update', 'kind': 'transcript', 'turn_order': order, 'speaker': speaker, 'text': text,
            'final': final}


def test_non_final_tokens_show_the_open_turn_and_are_replaced_each_response():
    live = SonioxLiveTranscript()

    first = live.apply_response({'tokens': [tok('Hel', final=False), tok('lo', final=False, start=200)]})
    second = live.apply_response({'tokens': [tok('Hello', final=False), tok(' there', final=False, start=300)]})

    # Nothing final yet: the provisional name, never claimed.
    assert first == [update(0, 'Person 1', 'Hello', False)]
    assert second == [update(0, 'Person 1', 'Hello there', False)]
    assert live.speakers.names == {}


def test_final_tokens_build_the_turn_and_a_new_speaker_closes_it():
    live = SonioxLiveTranscript()
    live.apply_response({'tokens': [tok('Hi', start=0), tok(' welcome', start=300), tok(' to', final=False, start=600)]})

    updates = live.apply_response({'tokens': [
        tok(' to', start=600), tok(' the', start=800), tok(' booth.', start=1000),
        tok(' Thanks', speaker='2', start=1400),
    ]})

    assert updates == [
        update(0, 'Person 1', 'Hi welcome to the booth.', True),
        update(1, 'Person 2', 'Thanks', False),
    ]
    assert live.speakers.names == {'1': 'Person 1', '2': 'Person 2'}


def test_a_speaker_change_before_tokens_are_final_is_a_new_update_for_the_same_turn_not_a_revision():
    live = SonioxLiveTranscript()

    a = live.apply_response({'tokens': [tok('So', speaker='2', final=False), tok(' we', speaker='2', final=False)]})
    b = live.apply_response({'tokens': [tok('So', speaker='1', final=False), tok(' we', speaker='1', final=False)]})
    c = live.apply_response({'tokens': [tok('So', speaker='1'), tok(' we', speaker='1', start=200)]})

    assert a == [update(0, 'Person 1', 'So we', False)]  # provisional: the first voice named
    assert b == []  # same name, same text: nothing new to send
    assert c == []  # now final but unchanged; the turn stays open until it ends
    assert all(u['kind'] == 'transcript' for u in a + b + c)
    assert live.finish() == [update(0, 'Person 1', 'So we', True)]


def test_names_follow_the_order_voices_are_first_final():
    live = SonioxLiveTranscript()
    live.apply_response({'tokens': [tok('Hello', speaker='3'), tok(' Hi', speaker='1', start=300)]})
    assert live.speakers.names == {'3': 'Person 1', '1': 'Person 2'}


def test_a_long_pause_after_a_sentence_starts_a_new_turn_for_the_same_voice():
    live = SonioxLiveTranscript()
    updates = live.apply_response({'tokens': [
        tok('We', start=0), tok(' sell', start=200), tok(' badges.', start=400, end=600),
        tok(' Also', start=600 + PAUSE_SPLIT_MS),
    ]})
    assert updates == [update(0, 'Person 1', 'We sell badges.', True), update(1, 'Person 1', 'Also', False)]


def test_a_pause_inside_a_sentence_keeps_the_turn():
    live = SonioxLiveTranscript()
    updates = live.apply_response({'tokens': [tok('We', start=0), tok(' sell', start=200 + PAUSE_SPLIT_MS * 2)]})
    assert updates == [update(0, 'Person 1', 'We sell', False)]


def test_control_tokens_are_ignored():
    live = SonioxLiveTranscript()
    updates = live.apply_response({'tokens': [tok('Hi'), {'text': '<end>', 'is_final': True}, tok('<fin>')]})
    assert updates == [update(0, 'Person 1', 'Hi', False)]


def test_finish_keeps_leftover_non_final_words_and_closes_the_last_turn():
    live = SonioxLiveTranscript()
    live.apply_response({'tokens': [tok('Call', start=0), tok(' me', final=False, start=200)]})

    assert live.finish() == [update(0, 'Person 1', 'Call me', True)]
    assert live.finish() == []


def test_segments_have_the_stored_shape_with_whole_words():
    live = SonioxLiveTranscript()
    live.apply_response({'tokens': [
        tok('Va', start=0, end=100), tok('nak', start=100, end=200, confidence=0.5), tok('kam', start=200, end=300),
        tok(' sir.', start=350, end=600),
        tok(' Hello', speaker='2', start=800, end=1000),
    ]})
    live.finish()

    assert live.segments() == [
        {'order': 0, 'speaker_label': '1', 'speaker': 'Person 1', 'text': 'Vanakkam sir.', 'start_ms': 0,
         'end_ms': 600, 'words': [
             {'text': 'Vanakkam', 'start': 0, 'end': 300, 'speaker': '1', 'confidence': 0.5},
             {'text': 'sir.', 'start': 350, 'end': 600, 'speaker': '1', 'confidence': 0.9},
         ]},
        {'order': 1, 'speaker_label': '2', 'speaker': 'Person 2', 'text': 'Hello', 'start_ms': 800,
         'end_ms': 1000, 'words': [{'text': 'Hello', 'start': 800, 'end': 1000, 'speaker': '2', 'confidence': 0.9}]},
    ]


def test_tokens_without_speakers_still_make_a_turn():
    live = SonioxLiveTranscript()
    updates = live.apply_response({'tokens': [tok('Note', speaker=None), tok(' this', speaker=None, start=200)]})
    assert updates == [update(0, None, 'Note this', False)]
    live.finish()
    [segment] = live.segments()
    assert (segment['speaker_label'], segment['speaker'], segment['text']) == ('', '', 'Note this')


def test_token_helpers():
    tokens = [tok('வண', language='ta'), tok('க்கம்', language='ta'), tok(' hello', language='en')]
    assert tokens_text(tokens) == 'வணக்கம் hello'
    assert dominant_language(tokens) == 'ta'
    assert [w['text'] for w in words_from_tokens(tokens)] == ['வணக்கம்', 'hello']
    assert dominant_language([tok('x')]) == ''
