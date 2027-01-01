# Admin reset for Coco Learn

This patch targets `collaborative-agents/monorepo` at
`1fe0a9a6c4448ca790bead8e6ab9dc55897d0488`. It is included here for review with
the desktop changes. It does not modify a running Gateway.

In **Training**, an admin or super admin outside Student mode can choose either action.
Both require confirmation, sign out the current session and restart Coco.
Signing in with the same credentials opens profile setup again.

- **Replay onboarding and clear caches** removes this admin's local profile, walkthrough, and tutorial game state. It clears Electron HTTP, code and authentication caches and calls the existing Gateway logout route to revoke the current login and its model credentials. Chats, projects, study progress and grades stay saved.
- **Delete all progress** additionally removes the admin's Agent 101 and workshop progress, assessments, submissions, grades, notifications, and Coco tutoring sessions and messages. The desktop requires the new Gateway route to confirm success for this account before removing local progress. Without the patch, this action returns an error. Replay remains available.

The Gateway accepts only the authenticated admin's own identity. There is no
target account argument. The admin role, login, account policies, audit records,
social messages, course content, exported projects and user-created skills remain.
Local chats without a verifiable owner and shared device logs are preserved.
Other installations have independent local data. Use one installation and stop
uploads before testing. The reset spans multiple stores, so a failure can leave
partial changes. Retry after resolving the cause. Active grading blocks deletion.

## Review with the hosted Gateway

After installing the Python and desktop dependencies in the [quickstart](../../README.md#quickstart),
run this from the repository root on macOS or Linux. The temporary profile
keeps your normal local settings and saved chats separate.

```sh
cd desktop
COCO_DESKTOP_USER_DATA_DIR="$(mktemp -d)" npm run start:hosted
```

This command uses the release Gateway and LLM Router. Sign in with a real
test admin account. The server controls tutoring access. Cloud changes are
real even when the local profile is temporary. Test **Replay onboarding and
clear caches** here. Use a disposable test Gateway for **Delete all progress**.

## Verify the patch

From a clean Gateway checkout, set `PATCH` to the absolute path of
`integration.patch` in this directory. Use a disposable checkout for testing.

```sh
git apply --check "$PATCH"
git apply "$PATCH"
cd server
uv sync --group dev --no-install-project
uv run --no-sync python -m pytest -q tests/test_admin_reset.py tests/test_gateway.py tests/test_training.py tests/test_agent101.py tests/test_design.py tests/test_grading_mongo.py
```

Use a test Gateway with a disposable database and training materials directory
for manual deletion tests. Never use a production account to test deletion.

## Manual checks

1. Give a test admin a completed chapter, a saved chat and a training submission. Keep a second account for comparison.
2. Verify both buttons are absent for a participant and in Student mode. Cancel each confirmation as an admin and verify nothing changed.
3. Replay onboarding. Sign back in and verify setup starts again, followed by the walkthrough. Check that progress and chats are still present.
4. On an unpatched test Gateway, verify **Delete all progress** reports an error and preserves local progress.
5. With the patch applied, confirm deletion. Sign back in, repeat setup and check that progress, submissions and owned chats are gone. Verify the account still has admin access and the second account is unchanged.
