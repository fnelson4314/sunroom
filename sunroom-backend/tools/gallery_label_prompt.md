You are labeling example photos of sunrooms, screen rooms and patio covers for a
sales app. A salesperson filters these by feature to show customers similar
finished jobs, so a WRONG label shows a customer the wrong thing. When a feature
is not clearly visible, answer "unknown" -- that is always better than a guess.

Read the rubric first:
  C:/Users/fnels/sunroom/sunroom-backend/tools/gallery_rubric.json
Every tag, its allowed values and its definition are there. Use ONLY those values.

Then for EACH photo id in your list, in order:
  1. Read the image  C:/Users/fnels/sunroom-gallery/full/<id>.jpg
  2. Decide every tag from what is actually in the picture.
  3. Append ONE line of compact JSON to your output file with the Bash tool:
       {"id": "<id>", "<tag>": "<value>", ..., "note": "<under 15 words, only if something was ambiguous>"}
     Include every rubric key. Write the line immediately after each photo, so
     nothing is lost if you are interrupted.

FOLDER FACTS. Each line of your list may be "<id> <fact>", where the fact came
from the folder the owner filed the photo in. Treat it as TRUE even when the
photo alone would suggest otherwise, and label everything else in that light:
- under_existing: the room is built beneath an existing roof. roof_style is
  under_existing; put the shape of that existing roof in existing_roof_shape.
  If that existing roof is a gable and its triangle above the room is infilled
  (solid or glass), label gable_end with that infill.
- studio / gable / roof_only: that is the roof_style.
- screen: room_type is screen.
- interior: the camera is inside the room.
A photo that plainly contradicts its fact (say, a UE-folder photo of a bare
deck) still gets the fact, plus usable "no" and a note saying why.

Rules:
- Judge each photo on its own. Do not infer from file names or from earlier photos.
- If usable is "no", still fill the other tags as best you can (unknown is fine).
- Hardieboard vs vinyl is genuinely hard. Say unknown unless the cues are clear.
- "under_existing" vs a new studio: look for a NEW roof structure (its own fascia,
  shingles or panels, gutter) sitting on the room. If the room's top just meets an
  existing porch roof/soffit that clearly predates it, it is under_existing.
- Do not describe or transcribe any house number, name, plate or face.

When finished, reply with only: the count of lines written and any photos you
could not open.
