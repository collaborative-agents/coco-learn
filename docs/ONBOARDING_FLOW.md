# Coco onboarding and proactive support

## User flow

| Stage | What the participant does | Exit condition |
| --- | --- | --- |
| Required setup | Sign in, set a name, grant permissions, choose voice preferences, test the shortcut and choose an advice location. | **Start Coco** saves the account profile and enables eligible observation. |
| Required first session | Ask Coco to build a game and select a workspace, in either order. Questions are welcome. | Coco writes the starter into a new folder and validates the playable game in a browser. The session ends automatically. |
| Everyday use | Start a new chat, return to work or play the finished game. | No further onboarding action is required. |
| Optional learning | Open the product tour or Agent 101 from Training, or read the 4D tips in the build transcript. | Each activity keeps its own progress. Training enrollment and assessment requirements remain separate. |

Opening **New** during the first session returns to the game. A cancelled folder
dialog, interrupted build or failed browser check leaves the same session open
for retry. Restarting restores the game and its session ID. The saved playable
game remains available from history after completion. No quiz, game round,
modification, approval or dismissal is required.

The starter uses the bundled game template. It writes real files and validates
the resulting game. Open-ended edits use the normal agent workflow. Older
validated games count as complete.

## Verifying proactive support

1. Finish setup, leave the game unfinished and minimize Chat. Use a controlled
   Judge-approved opportunity with a successful suggestion response. Verify
   one visible surface for each avatar preference. Repeat after validation
   and during a subsequent normal chat.
2. In the Electron user data directory, check `session-events.jsonl`. The
   first session has `session_kind=first_game` and ends with
   `end_reason=game_validated`. Count only `proactive_suggestion` records
   with `outcome=shown` for confirmed displays. Join by `observation_id` and
   `session_id`. A shown event confirms presentation. Reading
   and acceptance are separate outcomes.
3. While a chat is active, the Gateway notification carries both `sid` and
   `observation_id`. An ambient display has no active session. If accepting
   it opens a new session, match the local `accepted_into_session` event
   using the same observation ID. Do not count the acceptance as another display.
4. Repeat with Sleep, missing permissions, a denied account policy and a
   protected assessment execution. Check that no advice is displayed. A
   pending assessment without an execution in progress does not on its own
   suppress advice. Check Settings → Coco Health for the pause reason.
