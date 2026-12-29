# 6. Application accounts behind Cloudflare Access

Status: accepted

The admin hostname is behind Cloudflare Access. The Worker verifies the Access token itself, then asks for an
application account whose email matches it. Passwords are PBKDF2-SHA-256 hashes with a salt per user. Sessions are random
tokens in a `Secure`, `HttpOnly`, `SameSite=Strict` cookie, stored by hash, so disabling an account ends them at once.

There are two roles. An **admin** can do everything. A **scheduler** edits the schedule and the video library and sees
masked keys and a shorter history. The Worker enforces the roles and sends schedulers smaller responses; hiding a button
in the dashboard is not a security boundary.

An admin invites a scheduler by email without choosing a password. Only that verified Access identity can claim the
invitation.

**Limit.** Hosted Workers cap native PBKDF2 at 100,000 iterations, which is below current advice. Access in front of the
login and the lockout after failed attempts make up for part of it.
