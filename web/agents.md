# QueGenius quiz format — instructions for AI agents (and people)

QueGenius is a party quiz played on a TV, with phones as buzzers. Anyone can publish a quiz to the
**marketplace**; others pick it on their TV under *Vragen → Marktplaats*.

Your job: produce **one JSON object** in the format below, then publish it (see "Publishing").

## The JSON

```json
{
  "name": "Jaren 90",
  "description": "Muziek, tv en speelgoed uit de jaren negentig.",
  "author": "Quizmaster",
  "language": "nl",
  "questions": [
    { "type": "multiple", "level": 1, "question": "Welke band zong 'Wannabe'?", "correct": "Spice Girls", "wrong": ["All Saints", "TLC", "Destiny's Child"] },
    { "type": "truefalse", "level": 2, "statement": "De Tamagotchi kwam uit in 1996.", "answer": true },
    { "type": "estimate", "level": 2, "question": "In welk jaar verscheen de eerste Harry Potter?", "answer": 1997, "unit": "" },
    { "type": "order", "level": 2, "question": "Van oud naar nieuw", "items": [
        { "label": "Game Boy", "detail": "1989" }, { "label": "PlayStation", "detail": "1994" }, { "label": "Nintendo 64", "detail": "1996" } ] },
    { "type": "picture", "level": 1, "image": "https://upload.wikimedia.org/wikipedia/commons/…/Example.jpg", "question": "Welk speelgoed is dit?", "correct": "Furby", "wrong": ["Tamagotchi", "Flippo", "Diddl"] },
    { "type": "vote", "question": "Wie van ons had vroeger de meeste flippo's?" }
  ]
}
```

### Top-level fields

| field | required | rules |
|---|---|---|
| `name` | yes | max 60 characters. Shown as the quiz title on the TV. |
| `description` | no | max 300 characters. |
| `author` | no | max 40 characters (default "Anoniem"). |
| `language` | no | `"nl"` (default) or `"en"`. Write all questions and answers in this language. |
| `questions` | yes | 5 to 500 questions. 15–40 is a good size. |

### Question types

Every question has `type` and (except `vote`) `level`: `1` = easy, `2` = medium, `3` = hard. The TV can
filter on difficulty, so spread the levels (roughly a third each) and use them honestly.

| type | fields | how it plays |
|---|---|---|
| `multiple` | `question`, `correct`, `wrong` (1–3 strings) | Multiple choice; answers are shuffled. Speed earns points. |
| `truefalse` | `statement`, `answer` (`true`/`false`) | Fast round: 6 seconds. |
| `estimate` | `question`, `answer` (number ≥ 0), `unit` (e.g. `"km"`, `""` for years) | Everyone types a number; closest wins most points. |
| `order` | `question` (says what the order is, e.g. "Van klein naar groot"), `items`: 3–6 `{ "label", "detail" }` **listed in the correct order** | Players tap them in order; `detail` (max 40 chars) is shown at the reveal. |
| `picture` | `image` (https URL), `question` (optional), `correct`, `wrong` | The image is shown big on the TV. |
| `vote` | `question` ("Wie van ons…?") | Players vote for each other; needs 3+ players. No correct answer. |

Limits: question/statement max 220 characters, answers and labels max 80. All answers of one question must
differ. No duplicate questions.

## Writing good questions

- **Be correct.** Only use facts you are sure of. Avoid "currently", records and numbers that change; if you
  must, add the year ("in 2023").
- **Wrong answers must be plausible**: same category and style as the correct one (three other 90s bands,
  not a fruit). Similar length. Never "all of the above" or jokes.
- **Short.** It is read from a TV across the room: one sentence, no sub-clauses.
- **One clear answer.** No trick questions, no ambiguity ("largest" by what?).
- **Estimate**: pick numbers people can reason about (years, distances, counts). Put the unit in `unit`,
  not in the question.
- **Picture**: only direct links to images you know exist and may be shown (Wikimedia Commons is best:
  `https://upload.wikimedia.org/...`). The image must not show the answer as text.
- Mix types for fun: mostly `multiple`, plus a few `truefalse`, `estimate` and `order`.

## Publishing

- **By hand**: open `https://quizavond.sep.dev/maken`, paste the JSON, press *Controleren*, then *Publiceren*.
- **By API**:
  - Check first: `POST https://quizavond.sep.dev/api/market/validate` with the JSON as body
    (`Content-Type: application/json`). `200 {"ok":true,"count":…}` or `422 {"errors":[…]}` with exact
    paths like `questions[3].wrong: 1 tot 3 foute antwoorden`. Fix and retry.
  - Publish: `POST https://quizavond.sep.dev/api/market` with the same body. Returns
    `201 {"slug":"…","editToken":"…"}`. Keep the `editToken`: it is the only way to delete the quiz
    (`DELETE /api/market/<slug>` with header `X-Edit-Token: <token>`).
  - Max 600 kB per quiz, 10 uploads per hour.
- Read existing quizzes: `GET /api/market` (list), `GET /api/market/<slug>` (one quiz, in this format).

Do not publish quizzes with offensive content, personal information about real private people, or
copyrighted text. Quizzes can be removed.
