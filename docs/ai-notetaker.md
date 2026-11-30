# AI Notetaker (voice conversations and voice notes)

One document for the voice features: **Part A** is the API the mobile app uses, **Part B** is the
backend handover (how it is built, deployed and what is still open).

- [Part A — API](#part-a--api)
  - [A1. Booth conversation: WebSocket](#a1-booth-conversation-websocket)
  - [A2. After the call: REST](#a2-after-the-call-rest)
  - [A3. Quick voice notes: REST upload](#a3-quick-voice-notes-rest-upload)
  - [A4. Error codes](#a4-error-codes)
- [Part B — Backend handover](#part-b--backend-handover)

---

# Part A — API

Two ways to record:

| Mode | Who speaks | How | Lead needed? | Visitor consent? |
|---|---|---|---|---|
| **Booth conversation** (`mode: "conversation"`) | Staff and visitor, live | WebSocket `ws/voice/` (A1), then REST (A2) | No, link or create it later | Yes |
| **Quick voice note** (`mode: "note"`) | Staff only, up to 120 s | `POST voice-notes/upload/` (A3), then REST (A2) | Yes, at upload | No |

Every REST call uses the same access JWT in `Authorization: Bearer <JWT>`. REST paths start with
`https://<api-host>/api/v1/<workspace_id>/`. Who can record: members who may add leads in the
workspace (admins, event managers, sales reps; not viewers), on a **team plan** only.

## A1. Booth conversation: WebSocket

How the app records a booth conversation and shows a live, speaker-labelled transcript. One
WebSocket connection = one conversation.

### Connecting

- **URL:** `wss://<api-host>/ws/voice/` (local development: `ws://<laptop-ip>:8000/ws/voice/`).
- No subprotocol and **no token in the URL**. The login token goes inside `start`.
- Send `start` within **5 seconds** of connecting, or the server closes the connection.

### The four message types

| # | `type` | Direction | Encoding |
|---|---|---|---|
| 1 | `start` | app → server | JSON text |
| 2 | trigger | app → server | **binary** (audio frame, no JSON) |
| 3 | `update` | server → app | JSON text: the **only** thing the server ever sends |
| 4 | `stop` | app → server | JSON text |

#### 1. `start`

```json
{
  "type": "start",
  "token": "<access JWT>",
  "workspace_id": "5d0f6c2e-8b1a-4d7e-9c3f-1a2b3c4d5e6f",
  "consent": true,
  "sample_rate": 16000,
  "encoding": "pcm_s16le",
  "channels": 1
}
```

| Field | Required | Value |
|---|---|---|
| `token` | yes | The same access JWT the app uses for the REST API. Access tokens expire after 2 hours. |
| `workspace_id` | yes, unless `event_id` is sent | Workspace UUID (a string). If `event_id` is sent too, the event must belong to this workspace, otherwise `invalid_start`. |
| `consent` | yes | Must be JSON `true`: the visitor agreed to be recorded. The server stores when, and by whom, consent was confirmed. |
| `sample_rate` | yes | `16000` or `48000`. The web recorder sends 48000 when the device runs at 48 kHz, otherwise 16000; the mobile app may keep 16000. Every frame of the session uses this rate, the saved recording keeps it, and Soniox gets it as is. |
| `encoding` | yes | `"pcm_s16le"` |
| `channels` | yes | `1` |
| `event_id` | no | Event UUID. When sent, the workspace is the event's and `workspace_id` may be left out. |
| `lead_id` | no | Lead UUID in the same workspace. Without `event_id`, the conversation takes the lead's event (if it has one). |
| `timezone` | no | The device's IANA timezone, e.g. `"Asia/Kolkata"` (web: `Intl.DateTimeFormat().resolvedOptions().timeZone`). Dates the visitor says ("next Tuesday at 3") are read in it, for the follow-up date and the demo pre-fill; without it they stay empty. An unknown name is ignored, not rejected. |

The usual flow needs neither an event nor a lead: start with `workspace_id` and consent, record,
stop, read the summary, then **link or create a lead afterwards** (A2). Older apps that send
`event_id` keep working unchanged.

#### 2. trigger (audio frame)

A **binary** WebSocket message:

| Bytes | Content |
|---|---|
| 0–3 | Sequence number: unsigned 32-bit, **big-endian**. Starts at `0`, +1 per frame. |
| 4… | Audio: PCM 16-bit **little-endian**, mono, at the `sample_rate` from `start` (16 kHz or 48 kHz). |

- Send 100 ms per frame: at 16 kHz 3,200 audio bytes (3,204 in total); at 48 kHz 9,600 audio bytes
  (9,604 in total). Anything from 50 to 100 ms is fine.
- A whole message may be at most 0.5 s of audio: **16,000 bytes** at 16 kHz, **48,000 bytes** at 48 kHz.
- Send frames as they are recorded, in order. Re-sending a sequence number is harmless (the
  duplicate is ignored). Example header for frame 5: `00 00 00 05`.

#### 4. `stop`

```json
{"type": "stop"}
```

Optional, for tuning the microphone set-up (leave it out otherwise):

```json
{"type": "stop", "mic": {"ambient_dbfs": -52.3, "noise_mode": "auto", "noise_suppression": false, "context_sample_rate": 48000}}
```

`ambient_dbfs` is the room level measured in the first second (20th-percentile 50 ms level),
`noise_mode` the mode applied (`off` / `on` / `auto`), `noise_suppression` whether noise
suppression ended up on, `context_sample_rate` the device's audio rate. Stored on the
conversation as `audio_settings`; values out of range are dropped.

The server finishes the live transcript (a few seconds), sends `stopped`, then closes the
connection. **If the app disconnects without `stop`, the server still finishes, saves and
summarises everything**; the app just misses the last updates.

#### 3. `update` (server → app)

Every server message is `{"type": "update", "kind": ...}`:

| `kind` | Fields | When |
|---|---|---|
| `started` | `conversation_id`, `mic` | `start` was accepted. `mic` is `{"noise_mode": "off" \| "on" \| "auto", "threshold_dbfs": -45}`: whether to open the microphone with noise suppression (`auto`: only when the room measured at Start is louder than `threshold_dbfs`). Decide once; never switch during a recording. Apps that ignore it keep working. |
| `transcript` | `turn_order`, `speaker`, `text`, `final` | Live transcript of one speaker turn (see below). |
| `revision` | `turn_order`, `speaker` | **No longer sent** (it came from the previous speech-to-text provider). New apps can ignore it. |
| `progress` | `frames`, `seconds`, `last_seq` | Once per second after `started`: what the server has received so far (`last_seq` is `null` before the first frame). |
| `gap` | `expected` | A frame arrived with a sequence number above `expected`. Sent once per gap; the frame is **kept** and the server continues from it. |
| `error` | `code`, `message` | See [A4](#a4-error-codes). |
| `stopped` | `conversation_id`, `frames`, `seconds`, `file` | Everything is saved. `file` is the server-side recording path, for reference only; the server deletes the recording as soon as it has been handed over for the final transcript. |

```json
{"type":"update","kind":"started","conversation_id":"ddb674e9-1445-4c6e-b011-9628959822ae","mic":{"noise_mode":"auto","threshold_dbfs":-45.0}}
{"type":"update","kind":"transcript","turn_order":3,"speaker":null,"text":"We run about 20","final":false}
{"type":"update","kind":"transcript","turn_order":3,"speaker":"Person 1","text":"We run about 20 trade shows a year.","final":true}
{"type":"update","kind":"progress","frames":130,"seconds":13.0,"last_seq":129}
{"type":"update","kind":"gap","expected":57}
{"type":"update","kind":"error","code":"frame_too_large","message":"Frames can be at most 16000 bytes; got 20004."}
{"type":"update","kind":"stopped","conversation_id":"ddb674e9-1445-4c6e-b011-9628959822ae","frames":576,"seconds":57.53,"file":"tmp_recordings/ddb674e9-1445-4c6e-b011-9628959822ae.wav"}
```

### Showing the live transcript

- Keep **one bubble per `turn_order`**. Each `transcript` update carries the **whole text of
  that turn so far**, not a piece to append, so replace the bubble's text.
- `final: false`: the turn is still being spoken (show it dimmed). `final: true`: settled, never
  changes again (its speaker included).
- `speaker` is often `null` while a turn is in progress; show a placeholder until it has one.
- The first voice heard is **`Person 1`**, the next **`Person 2`**… A voice keeps its name for the
  whole conversation. The server does not know which voice is the staff member, so don't treat
  `Person 1` as "me".

### A whole session

```text
app    → {"type":"start","token":"…","workspace_id":"…","consent":true,"sample_rate":16000,"encoding":"pcm_s16le","channels":1}
server → {"type":"update","kind":"started","conversation_id":"…","mic":{"noise_mode":"auto","threshold_dbfs":-45.0}}
app    → [binary frame 0] [binary frame 1] …            (every 100 ms)
server → {"type":"update","kind":"progress","frames":10,"seconds":1.0,"last_seq":9}
server → {"type":"update","kind":"transcript","turn_order":0,"speaker":null,"text":"Hi, welcome to","final":false}
server → {"type":"update","kind":"transcript","turn_order":0,"speaker":"Person 1","text":"Hi, welcome to the Pana Outbound booth.","final":true}
…
app    → {"type":"stop"}
server → {"type":"update","kind":"stopped","conversation_id":"…","frames":576,"seconds":57.53,"file":"tmp_recordings/….wav"}
         (server closes, code 1000)
app    → GET   conversations/<conversation_id>/          (until "status": "ready")
app    → PATCH conversations/<conversation_id>/lead/     {"lead_id": "…"}     or
         POST  conversations/<conversation_id>/create-lead/
```

## A2. After the call: REST

All under `/api/v1/<workspace_id>/conversations/`. Conversations are listed per workspace;
there are no event-scoped conversation URLs. Voice notes use the same endpoints.

| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `` | `?lead=none` (only without a lead), `?search=<text>`, `?page=` | Newest first, 20 per page: `{count, next, previous, results}`. |
| GET | `<id>/` | — | Poll every 5 s while `status` is `live` or `processing`. |
| PATCH | `<id>/speakers/` | `{"speaker_names": {"1": "Person 2", "2": "Person 1"}}` | Rename or swap speakers; `409` while `live`/`processing`. |
| PATCH | `<id>/lead/` | `{"lead_id": "<uuid>"}` | Link an existing lead, once. |
| GET | `<id>/create-lead/` | — | The new-lead form's starting values, from what the visitor said. |
| POST | `<id>/create-lead/` | `{"first_name", "last_name", "email", "phone", "company", "job_title"}` (all optional) | Create a lead and link it, in one step. |
| DELETE | `<id>/` | — | Discard the recording. |

### Statuses

| `status` | Meaning | App action |
|---|---|---|
| `live` | WebSocket recording in progress | Show the live transcript |
| `processing` | Final transcript and AI summary being made (usually under a minute) | Poll every 5 s |
| `ready` | Done: `segments`, `analysis` and `title` are final | Stop polling |
| `failed` | Couldn't be transcribed; `error_message` says why | Show it |
| `awaiting_upload` | Server-side only: a voice-note upload that wasn't accepted. Never listed. | — |

### What a conversation returns

- **List and detail:** `id`, `mode` (`"conversation"` or `"note"`; there is no server-side filter
  on it), `title` (a short AI headline, empty until `ready`), `status`, `recorded_at`,
  `started_at`, `ended_at`, `duration_seconds`, `summary` (one point per line), `interest_level`
  (`hot` / `warm` / `cold` / `null`), `error_message`, `workspace`, `event`, `event_name` (both
  `null` when recorded without an event), `lead`, `lead_name`, `lead_company`, `can_link_lead` (no
  lead yet and this user may link one), `event_mismatch`, `timezone` (from `start`, or `""`),
  `speaker_names`, `speaker_meta`, `created_by_name`.
- `contact_name` and `contact_company`: who the conversation was with, for a row such as
  "Vicky · Mathiverse". From the linked lead, otherwise from what the visitor said; `""` when
  nobody was identified. `?search=` matches them, the title, the lead's name or company, and the summary.
- **Detail only:** `segments` (the final transcript: `order`, `speaker`, `speaker_label`, `text`,
  `start_ms`, `end_ms`; a voice note has one segment with `speaker: ""`), `live_segments` (the live
  preview, kept for comparison), `analysis` (`summary`, `key_points`, `action_items`,
  `contact_details`, `interest_level {level, reason}`, `products_or_topics`, `lead_fields`, `demo`,
  `nothing_to_summarise`), `audio_settings`, and for the "Book demo" button:
  - `lead_details`: the linked lead as the demo form takes it (`id`, `person`, names, `email`,
    `company`, `event`), or `null`.
  - `upcoming_demo`: the lead's next demo still ahead (`id`, `start_time`, `end_time`,
    `timezone`, `mode`, `status`), or `null`. When set, show "Demo already booked" instead.
  - `demo_prefill`: `{requested, date, start, end, duration_minutes, timezone, notes}`, or
    `null` without a lead or a summary. `date` (`YYYY-MM-DD`) and `start`/`end` (ISO 8601) are
    `null` unless the visitor clearly agreed a day (and a time) that is still ahead.
  - The booking itself uses the existing demo APIs: `POST /api/v1/demo-bookings/check-overlap/`
    and `POST /api/v1/demo-bookings/create/`.
- **Speaker names:** after the final pass (and again when a lead is linked), "Person N" is
  replaced by a real name only when clearly known: a name the speaker says about themselves,
  the linked lead's full name for the one identified visitor, or the recorder's name for the
  one staff speaker. `speaker_meta` has, per label, `source` (`"ai"` or `"person"`), `role` and
  `recorder`; a label renamed through `speakers/` becomes `"person"` and the AI never renames it
  again. Names are stored plain: show "(you)" yourself for the recorder.
- **Too little speech:** `analysis.nothing_to_summarise` is `true` and the summary reads "Nothing
  to summarise: the recording has too little clear speech." Nothing is written to the lead.

### What happens on the lead automatically

Once a conversation is `ready` and has a lead (linked at start, linked later or created), the
server writes to the lead by itself; no extra call:

- One lead note ("AI conversation summary" / "AI voice note summary") and one activity.
- The interest level, only when no person has set it.
- Empty lead fields, only when empty and the AI's confidence is at least 0.8 (`analysis.lead_fields`,
  each with `confidence` and `said_by`): company, email, phone, WhatsApp, job title, last name,
  website, city, state, country, industry, department, employee count, company size, interested in,
  decision role, purchase timeline, budget, meeting intent, customer type, next action, next
  follow-up date, current tool.
- The lead score is recomputed.
- It never overwrites what a person entered; a different value it hears is only noted in the
  activity. Details matching a team member's own email, phone or company are never used; an email
  or phone another lead already has is flagged, not filled. Nothing is pushed to a CRM.

### Linking a lead: `PATCH <id>/lead/`

- Allowed for whoever recorded the conversation, or an admin or event manager.
- Only while the conversation has no lead (again if its lead is deleted).
- A conversation without an event takes the lead's event. One that already has an event keeps
  it; if the lead belongs to another event (or to none), the response says `"event_mismatch": true`.
- A `ready` conversation updates the lead straight away; one still `live` or `processing` stores
  the lead and the update follows when the summary is ready.

| Status | When |
|---|---|
| `200` | Linked; the body is the conversation. |
| `400` | `lead_id` missing, not a UUID, or not a lead in this workspace. |
| `403` | Not the recorder, an admin or an event manager (or no permission to edit leads). |
| `404` | No such conversation in this workspace. |
| `409` | Already linked (`"code": "already_linked"`). |
| `503` | The lead couldn't be updated, so nothing was linked; try again (`"code": "lead_update_failed"`). |

### Creating a lead: `GET` / `POST <id>/create-lead/`

For a visitor who isn't a lead yet. Same permission as linking.

- `GET` returns the form's starting values from what the visitor said:
  `{"first_name", "last_name", "email", "phone", "company", "job_title"}` (`""` when unknown).
- `POST` takes the same fields, all optional: anything sent wins, anything left out comes from
  what the visitor said. A first name is required (sent or heard). The lead is created through the
  same code as the Contacts page (so the workspace's automatic CRM sync, if any, applies to the new
  lead), then linked as above. All or nothing: if the link fails, no lead is created.

| Status | When |
|---|---|
| `201` | Created and linked; the body is the conversation. |
| `400` | Bad fields, or no first name (`{"first_name": ["First name is required."]}`). |
| `403` | Not the recorder, an admin or an event manager. |
| `409` | `"code": "already_linked"`, or `"code": "lead_exists"`: that email is already a lead; the body has `"lead": {"id", "name", "company"}`, so offer to link it instead. |
| `503` | The lead update failed; nothing was created (`"code": "lead_update_failed"`). |

### Deleting a conversation: `DELETE <id>/`

The "Discard" action.

- Allowed for whoever recorded the conversation, or an admin or event manager.
- Not while the conversation is `live` (stop it first). A conversation still `processing` may be
  deleted: the after-call pass stops and still deletes the speech-to-text service's copy.
- What was already written to a linked lead (note, activity, filled fields) stays on the lead.

| Status | When |
|---|---|
| `204` | Deleted. |
| `403` | Not the recorder, an admin or an event manager. |
| `404` | No such conversation in this workspace. |
| `409` | Still recording (`"code": "live"`). Right after `stop` this can last a second; retry shortly. |

## A3. Quick voice notes: REST upload

A staff member records up to 120 seconds about a lead, in their own words. The backend
transcribes it, writes an AI summary and fills the lead.

The phone records **offline**, keeps the file, and uploads it **once** when it is online. The
server passes the audio straight to the speech-to-text service and **keeps no copy**: no S3 and
no file on our servers. The speech-to-text service's copy is deleted as soon as the transcript is
fetched.

```
record (offline OK) ──► POST voice-notes/upload/ ──► poll GET conversations/<id>/
                          (one call, multipart)       (every 5 s, until ready/failed)
```

> **Changed from v1:** `presign`, the S3 `PUT` and `complete` are gone. Their URLs now return 404.

- **A lead is required.** A voice note is always about one lead of the workspace. The note gets
  the lead's event, if the lead has one.
- **No visitor consent is needed**, because only the staff member's voice is recorded. Don't use
  this flow to record a visitor; use the booth conversation (A1), which asks for consent.

### Recording format and limits

| Limit | Value |
|---|---|
| Length | at most **120 s**. The server allows 121 s for encoder padding; stop the recorder at 120 s. |
| File size | at most **5 MiB** (5,242,880 bytes), more than 0 |
| Formats | m4a / mp4 / AAC (phones), webm / ogg (browsers), wav |

- **Recommended on phones:** AAC in an `.m4a` container, mono, 16–44.1 kHz, about 64 kbps
  (iOS `AVAudioRecorder` with `kAudioFormatMPEG4AAC`; Android `MediaRecorder` with `MPEG_4` + `AAC`).
  120 s at 64 kbps is about 1 MB.
- **WAV only as 16 kHz, mono, 16-bit.** Larger WAV doesn't fit 120 s into 5 MiB.
- The server checks the **file's actual bytes**, not its name or content type. A file that isn't
  one of these formats gets `400 invalid_audio`.
- For WAV and m4a/mp4, the server **reads the real length** from the file. Over 121 s is
  `400 too_long`. For the other formats it trusts `duration_seconds` until the transcription
  reports the real length, which then replaces it.

### 1. When recording starts

Generate a **UUID v4** for the recording and store it **with the file**, together with
`lead_id`, `workspace_id`, `recorded_at` (when recording started, ISO 8601 with a timezone)
and `duration_seconds`. The `client_uuid` is what makes the upload safe to repeat. **Never make a
new one for the same recording**, or the server sees a second, separate note.

### 2. `POST voice-notes/upload/`

`multipart/form-data`:

| Field | Rules |
|---|---|
| `client_uuid` | UUID. The same value on every retry of this recording. |
| `lead_id` | A lead of this workspace. It can't change for a `client_uuid`. |
| `recorded_at` | ISO 8601. Not more than 5 minutes in the future (phone clocks drift); can be days in the past. |
| `duration_seconds` | Above 0 and at most 121, e.g. `45.2` |
| `audio` | The file. The file name is not used. |
| `timezone` | Optional. The phone's IANA timezone, e.g. `Asia/Kolkata`. Dates said in the note ("call him Friday") are read in it; without it they stay empty. An unknown name is a `400`. |

**`202 Accepted`:** the note was accepted now. **`200 OK`:** it was already accepted by an
earlier request (a retry). Same body in both cases:

```json
{
  "conversation_id": "a3c4e5f6-1111-4222-8333-944455556666",
  "client_uuid": "6f1c2b8e-4d0a-4c55-9a3e-2b7d8c1e9f00",
  "status": "processing",
  "duration_seconds": 45.2
}
```

- **On 202 or 200 the server owns the note: delete the local file.** Store `conversation_id`.
- On a retry, `status` may already be `ready` or `failed`.
- **How long it takes:** the request returns once the speech-to-text service has the file,
  usually 1–3 s after the upload finishes, plus the upload itself (5 MiB at 1 Mbit/s is about
  40 s). Use a **120 s request timeout**, and upload one note at a time.

### 3. Poll `GET conversations/<conversation_id>/`

Poll every 5 seconds until `status` is `ready` or `failed` (usually under a minute). After about
5 minutes, stop polling and check again later; the note keeps processing on the server.

```json
{
  "id": "a3c4e5f6-...",
  "mode": "note",
  "client_uuid": "6f1c2b8e-...",
  "lead": "0b4c9e3e-...",
  "status": "ready",
  "recorded_at": "2026-10-03T04:45:00Z",
  "duration_seconds": 47.2,
  "error_message": "",
  "analysis": {
    "title": "Priya from Acme Expos wants a demo",
    "summary": "Priya from Acme Expos wants badge printing for 20 shows.\nAsked for a demo next week.",
    "key_points": ["..."],
    "action_items": ["Send pricing deck"],
    "contact_details": {"name": "...", "company": "...", "phone": null, "email": "...", "role": "...", "said_by": null},
    "interest_level": {"level": "hot", "reason": "Wants a demo"},
    "products_or_topics": ["badges"],
    "suggested_interested_in": ["..."]
  },
  "segments": [{"order": 0, "speaker": "", "text": "Met Priya Nair, operations head at Acme Expos..."}]
}
```

- **The transcript** is `segments[0].text`. A note has one voice, so there are no speaker names.
- **`failed`:** `error_message` says why. The audio is gone by then, so the note can't be re-sent.
- **`ready` with an `error_message`** starting "Lead update failed": the note itself is fine, but
  writing to the lead didn't work.
- The lead is updated automatically as described in A2, with the note titled "AI voice note summary".

### Offline and retry rules

1. **Keep the file until the upload returns `202` or `200`.** Only then delete it.
2. **Always retry with the same `client_uuid`**, after a timeout too. Even if the first request
   actually got through, the retry returns that same note (`200`). There is never a second note
   or a second transcription.
3. **Retry automatically, with backoff: 30 s, 2 min, 10 min, then on every app start or
   reconnect,** for: no connection or a timeout; `503 transcription_unavailable`;
   `409 upload_in_progress`; any other `5xx`.
4. **Don't retry automatically; show the message,** for: `400` (bad file or fields); `403` (no
   permission, or not a team plan); `409 client_uuid_conflict` (make a new `client_uuid`).
5. If the app is killed mid-upload, the stored file plus its `client_uuid` is all you need.

### Example (curl)

```bash
API=https://<api-host>/api/v1/$WS
UUID=$(uuidgen | tr A-Z a-z)

curl -s -X POST "$API/voice-notes/upload/" -H "Authorization: Bearer $TOKEN" \
  -F client_uuid=$UUID -F lead_id=$LEAD \
  -F recorded_at=2026-10-03T10:15:00+05:30 -F duration_seconds=45.2 \
  -F audio=@note.m4a > upload.json          # 202 (or 200 on a retry)

curl -s "$API/conversations/$(jq -r .conversation_id upload.json)/" -H "Authorization: Bearer $TOKEN"
```

## A4. Error codes

### WebSocket (`{"type":"update","kind":"error","code":"…","message":"…"}`)

| `code` | Meaning | Connection |
|---|---|---|
| `invalid_start` | `start` is missing a field (neither `workspace_id` nor `event_id`), a UUID is wrong, `event_id` belongs to another workspace than `workspace_id`, or the format isn't 16000 or 48000 / pcm_s16le / 1 | closed (4400) |
| `consent_required` | `consent` is not `true` | closed (4400) |
| `unauthenticated` | token missing, invalid or expired | closed (4001) |
| `forbidden` | workspace, event or lead not found, no permission there, or not a team plan ("Voice recording is available on team plans only.") | closed (4403) |
| `start_timeout` | no `start` within 5 seconds | closed (4408) |
| `not_started` | audio or `stop` sent before `start` | stays open |
| `already_started` | a second `start` on the same connection | stays open |
| `frame_too_large` | frame over 0.5 s of audio: 16,000 bytes at 16 kHz, 48,000 at 48 kHz (dropped) | stays open |
| `invalid_frame` | frame under 4 bytes, or an odd number of audio bytes (dropped) | stays open |
| `unknown_type` | any other text message, including text that isn't JSON | stays open |
| `transcription_unavailable` | live transcription couldn't start or stopped mid-call; recording continues and the conversation is still transcribed after `stop` | stays open |
| `save_failed` | saving failed at the end | closed (1011) |

Close codes: `1000` normal (after `stopped`), `1011` save failed, `4001` unauthenticated,
`4400` bad `start`, `4403` forbidden, `4408` start timeout.

### Voice-note upload

Errors are JSON. Field errors use the usual format
(`{"audio": ["The file can be at most 5 MiB (5242880 bytes)."]}`). The others have `detail` and `code`:

| Status | `code` | When | What the app does |
|---|---|---|---|
| 400 | (field errors) | Missing or invalid field: `audio` empty or over 5 MiB, `duration_seconds` out of range, `recorded_at` in the future, unknown `lead_id`, bad `client_uuid` | Show it, don't retry |
| 400 | `invalid_audio` | Not a supported audio file, or a damaged one | Show it, don't retry |
| 400 | `too_long` | The file is measured at over 121 s | Show it, don't retry |
| 403 | — | No permission, workspace being deleted, or not a team plan | Show it |
| 409 | `client_uuid_conflict` | This `client_uuid` belongs to another note (other lead or user) | Make a new `client_uuid` |
| 409 | `upload_in_progress` | Another request for this `client_uuid` is still sending it | Keep the file, retry in 30 s |
| 503 | `transcription_unavailable` | The transcription service can't take it right now; nothing was kept | Keep the file, retry with backoff |

### Not available yet

- The production API does not serve WebSockets yet; use a local or dev setup until that
  deployment change lands (see B4, the `voice-realtime` service).
- Tamil: the live model supports Tamil, but its quality hasn't been measured. The after-call pass
  gives the final transcript.

---

# Part B — Backend handover

Branch `feature/voice-conversations`, first written 2026-10-09, updated 2026-10-11. Nothing is
committed yet.

## B1. What is built and working

| Part | Where | State |
|---|---|---|
| Live session | `ws/voice/` → `apps/conversations/consumers.py`, contract in A1 | Working. Audio is forwarded to Soniox real-time; bubbles come back as `transcript` updates. The WAV is saved on Stop. |
| Final pass | `tasks.reprocess_conversation` → `services/stt.py` → `services/soniox_async.py` | Working. Uploads the WAV, transcribes it with diarization, replaces the live segments, then runs the AI analysis. If the conversation is deleted meanwhile, it stops quietly and still deletes Soniox's copy. |
| Live segments kept | `Conversation.live_segments` (migration 0007) | What the bubbles showed is stored at Stop and kept after the final pass, for comparison. The detail API returns it as an optional field. |
| AI analysis | `services/analysis.py` | Working. Produces title, summary, key points, next steps, contact details, lead fields and interest level. An empty result gets a neutral title ("Short conversation" / "Short voice note") and the text "Nothing to summarise: the recording has too little clear speech." |
| Lead update | `services/lead_sync.py` | Working. Writes one note, one activity, the interest level and lead fields (fill-only), with no automatic CRM push. A "nothing to summarise" result is never written to a lead. |
| Voice notes | `api/voice_note_urls.py`, `services/voice_notes.py`, A3 | **No S3.** The phone records offline and uploads once. The server sends the file straight to Soniox (no diarization) and stores nothing. Idempotent on `client_uuid`. Soniox's copy is deleted after the transcript is fetched. |
| Link lead later | `PATCH .../conversations/<id>/lead/`, `services/lead_link.py` | Working. Record first, link later; the conversation takes the lead's event. |
| Create lead | `POST .../conversations/<id>/create-lead/`, `services/lead_create.py` | **New (2026-10-11).** Creates the lead (via `LeadCreateSerializer`, with a person found by email, then phone, else new) and links it in one transaction. `409 lead_exists` when the email is already a lead. |
| Delete | `DELETE .../conversations/<id>/` | **New (2026-10-11).** Recorder, admin or event manager; `409 live` while recording; allowed while processing. Needs the leads `create` permission, not `delete`. |
| AI Notetaker page | `frontend/pages/events/[workspaceId]/ai-notetaker/index.tsx`, `components/ai-notetaker/`, `lib/aiNotetaker/` | **Rebuilt 2026-10-11**, behind `NEXT_PUBLIC_AI_NOTETAKER=1`. Tabs Notes (history, search, delete) / Transcript / Summary; a white capture card (wave, timer, mic button); processing steps in the Summary tab; Link / Create lead; Save / Discard when leaving a fresh recording (back arrow, sidebar, browser back); a silent-mic warning naming the input device. |
| Browser audio | `lib/aiNotetaker/recorder.ts` | An AudioWorklet (inlined as a Blob, no file in `public/`) turns the mic into 100 ms PCM16 frames: 48 kHz passes through, any other rate is linearly resampled to 16 kHz. Audio captured before `started` is buffered and sent, so opening words aren't lost. Echo cancellation, noise suppression and auto gain are off. |
| Soniox context | `services/stt_context.py` | Live and final pass both send a context: a description of a booth conversation, plus terms (the recorder's name, the workspace, "Pana Outbound", and the linked lead's name and company). |
| Silent microphone (server) | `consumers.py` | An all-zero recording is saved as `failed` with "No speech captured: the microphone sent only silence…" and is **not** sent to Soniox. A recording with sound but no words gets "No speech captured: nothing in the recording could be transcribed." |

## B2. Speech-to-text: Soniox (the only provider)

- **Soniox is the only provider.** AssemblyAI and the provider switch were removed on 2026-10-09.
  `services/stt.py` (async) and `services/soniox_stream.py` (live) serve conversations and voice notes.
- **Models:** live `stt-rt-v5` (`SONIOX_LIVE_MODEL`), final pass `stt-async-v5` (`SONIOX_ASYNC_MODEL`).
- **Language hints:** `SONIOX_LANGUAGE_HINTS`. On 2026-10-09 the default was `en,ta`, checked by
  replaying a real Tamil + English recording through the final pass three ways: `en,ta` kept Tamil
  in Tamil script and English in Latin; `en` alone returned no text; no hints returned one Kannada
  word. Hints bias recognition; they don't restrict it. **Note (2026-10-11):** the code default is
  now `en` only, and `test_the_soniox_defaults_are_v5_models_with_english_and_tamil_hints` fails
  because of it. Decide which is wanted and align the default and the test.
- **Diarization and language identification:** both on, live and final. Endpoint detection is
  off: Soniox says it lowers speaker accuracy.
- **Cost (soniox.com/pricing, 2026-10-09):** real-time $0.12 per audio hour, async $0.10. A
  conversation is billed twice (live and final), about $0.22 per hour or $0.004 for a 1-minute
  conversation. A voice note is billed once, at the async rate. The context (about 60 tokens) is
  negligible.
- **Deletion:** after every final pass, `reprocess_conversation` deletes the Soniox transcription,
  then the uploaded file, in a `finally` block, whatever the outcome. A failed delete is logged and
  never raised; Soniox removes both after 30 days anyway. Real-time sessions leave nothing to delete.
- **The key** stays server-side. It travels only in the `Authorization` header and is never
  logged or sent to the phone.

## B3. Environment variables (names only)

**Backend.** The API, the voice (daphne) service and the Celery worker all need the same values.
- `SONIOX_API_KEY`; optional `SONIOX_LIVE_MODEL`, `SONIOX_ASYNC_MODEL`, `SONIOX_LANGUAGE_HINTS`
- AI analysis: `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`; optional `SOCIAL_CARDS_AI_PROVIDER`, `ANTHROPIC_MODEL`
- Microphone set-up (optional): `VOICE_MIC_NOISE_MODE` (off | on | auto, default auto), `VOICE_MIC_NOISE_THRESHOLD_DBFS` (default -45)
- `DEBUG` must be off in production: with `DEBUG` on, server WAVs are kept (for local testing).
- Voice notes need nothing extra: no bucket, no AWS settings.
- Already present: `DATABASE_URL`, `REDIS_URL`, `SECRET_KEY`, etc.

**Delete from Railway** (API, voice service and worker) if they were ever set: `ASSEMBLYAI_API_KEY`,
`ASSEMBLYAI_STREAMING_MODEL`, `ASSEMBLYAI_LANGUAGES`, `ASSEMBLYAI_LIVE_LANGUAGES`,
`ASSEMBLYAI_LIVE_MODE`, `ASSEMBLYAI_LIVE_MAX_SPEAKERS`, `VOICE_STT_PROVIDER`,
`VOICE_NOTES_S3_BUCKET`, `VOICE_NOTES_UPLOAD_URL_EXPIRY_SECONDS`, `VOICE_AUDIO_DIAGNOSTICS`.
The code no longer reads any of them.

**Frontend (Vercel):**
- `NEXT_PUBLIC_AI_NOTETAKER=1`
- `NEXT_PUBLIC_VOICE_WS_URL` = `wss://<voice service host>/ws/voice/`. Without it, the page uses
  the API host, which runs gunicorn and cannot serve WebSockets.
- Already present: `NEXT_PUBLIC_API_URL`

## B4. Deploy steps (dev-stage first, then production)

1. **Migrations** in `apps/conversations`: 0007 adds `live_segments`, 0008 `audio_settings`, 0009
   drops `audio_s3_key`, 0010 renames the `assemblyai_*` ids to `stt_*` (data kept), 0011 adds lead
   fills and the timezone, 0012 adds `speaker_meta`. The API service applies them on deploy through
   `railway.json` → `scripts/migrate.sh`; check the deploy log. Locally: `python manage.py migrate conversations`.
2. **New Railway service `voice-realtime`.** Same repo and Dockerfile as the API. Start command
   `daphne -b 0.0.0.0 -p $PORT project.asgi:application`. Same backend variables as the API, a
   public domain, and **one replica**. The finished WAV is written to `tmp_recordings/`, uploaded
   to Soniox right after Stop, **then deleted**, whether the upload worked or not (kept only with
   `DEBUG` on). A redeploy during a recording loses that recording. `channels_redis` uses
   `REDIS_URL`; the consumer uses no groups.
3. **Celery worker.** It runs the final pass, the analysis and the lead update. Give it the same
   `SONIOX_*` and AI keys, and redeploy it with this code.
4. **Frontend.** Set `NEXT_PUBLIC_AI_NOTETAKER=1` and `NEXT_PUBLIC_VOICE_WS_URL`, then redeploy.
   The microphone permission rule for `/ai-notetaker` is in `frontend/next.config.js`.
5. **Smoke test.** Record about 20 s on the AI Notetaker page and check: bubbles appear; after
   Stop the Summary tab shows the processing steps and then the summary; the Soniox file and
   transcription list is empty afterwards; no WAV is left in the voice service's `tmp_recordings/`.
6. **Test a 5 MB voice-note upload on dev-stage** before giving the mobile team the go-ahead.
   Railway's proxy limits on request body size and time **have not been verified**. Upload a 5 MiB
   m4a with the curl example in A3 over a throttled connection (`curl --limit-rate 128k`). Expect
   `202`, then `ready`. A `413` or a cut connection means the proxy needs a higher limit.

### Run it locally

1. In `backend/.env`: `SONIOX_API_KEY` and an LLM key. Never put real keys in `.env.example`.
2. `pip install -r requirements.txt` (adds `daphne` and `aiohttp`) and `python manage.py migrate conversations`.
3. Run **daphne, not `runserver`**: `runserver` doesn't serve WebSockets here. Daphne serves the
   normal HTTP API on the same port and doesn't reload code, so restart it after backend edits.
   ```powershell
   cd backend
   venv\Scripts\activate
   daphne -b 0.0.0.0 -p 8000 project.asgi:application
   ```
4. Frontend: `NEXT_PUBLIC_AI_NOTETAKER=1` in `frontend/.env.local`, `npm run dev`, then open
   **AI Notetaker** in a team workspace.

Without `SONIOX_API_KEY` the socket still records, but the conversation ends as `failed`
("Transcription is not configured").

## B5. Known limitations

- **Live preview accuracy.** The live model is much weaker than the final pass, especially on
  Tamil: it wrote Tamil speech as invented English, merged two speakers into one bubble and missed
  a quiet speaker. The page labels the live text as a preview; the final pass replaces it.
- **Tamil and English in one recording.** With `en,ta` the final pass can still write an English
  sentence in Tamil script. Soniox documents this; restricting to one language is its only fix.
- **Final passes vary between runs.** The same 33 s file gave three segments one day and two the next.
- **Speaker count.** Soniox has no speaker-count option; similar voices can merge.
- **Microphone distance.** Speech more than about 1 m from the phone comes in near -35 dBFS
  against a -40 dBFS room. Keep the phone between the speakers.
- **Silent microphone.** A muted mic (Windows mute, mic-mute key) sends zeros: the browser
  reports the track as muted. The page warns after 3 s, naming the device, and the server marks
  the recording "No speech captured", but that recording is lost.
- **Leaving mid-recording.** Closing the socket without `stop` (tab closed, crash) still saves and
  summarises the recording. The web page asks Save / Discard on its own back arrow, sidebar links
  and the browser back button, but a closed tab only gets the browser's "Leave site?" prompt.

## B6. Open items

- **API request slots (voice-note uploads).** Production gunicorn runs **2 workers × 2 threads =
  4 requests at a time** per API instance (`scripts/start.sh`, `--timeout 300`). A voice-note
  upload holds one slot for the whole upload (about 40 s for 5 MiB at 1 Mbit/s). If notes are used
  at scale, raise `--threads` or move uploads to their own service.
- **Hardening.** The daphne service is a single instance. Renaming a speaker does not re-run the
  analysis or the lead update. The local test user `voice-notes-test@local.test` should be kept or
  deleted. Commit a8879712 makes lead notes and interest-level saves push to HubSpot; the AI sync
  guards against it, but it is a product decision.
- **Consent.** The web page no longer asks the recorder to confirm consent; it always sends
  `consent: true`. Staff must ask visitors out loud; decide whether that is acceptable.
- **Visibility rule.** Everyone with the workspace leads permission sees every recording in the
  workspace. Linking, creating a lead and deleting are limited to the recorder, admins and event
  managers. Decide whether recordings should be private to the recorder.
- **Security findings, not caused by this branch:** the S3 bucket `mathiverse` is public-read
  (never store recordings there); the Upstash Redis password is committed in
  `RAILWAY_ENV_VARS.md` and in git history (**rotate it**); `common.jev_client` is missing from git
  (`apps/leads/services/lead_ocr_jev.py` fails at import).

## B7. Tests

Run backend tests with a settings shim that uses a local-memory cache (the local cache is the
shared dev-stage Redis) and, locally, a text column for the pgvector field.

| Check | Result |
|---|---|
| `pytest apps/conversations`, 2026-10-11 | All pass except `test_the_soniox_defaults_are_v5_models_with_english_and_tamil_hints` (the `en` vs `en,ta` default, B2). |
| New on 2026-10-11 | `tests/test_create_lead.py` (8), delete tests in `tests/test_api.py`, discard-while-processing tests in `tests/test_soniox_post_session.py`. |
| Frontend | `npx tsc --noEmit` is clean for the notetaker files. The page has not been click-tested end to end in a browser. |

## B8. Git

Nothing is committed. Untracked, to commit: `backend/apps/conversations/`, `docs/ai-notetaker.md`,
`frontend/components/ai-notetaker/`, `frontend/lib/aiNotetaker/`,
`frontend/pages/events/[workspaceId]/ai-notetaker/`. Modified tracked files include
`backend/project/api/v1/urls.py`, `backend/project/asgi.py`, `backend/project/settings/base.py`,
`backend/requirements.txt`, the two `.env.example` files, `frontend/README.md`,
`frontend/components/layout-sidebar.tsx` and `frontend/next.config.js`.
`backend/tmp_recordings/` is ignored by `.gitignore`.
