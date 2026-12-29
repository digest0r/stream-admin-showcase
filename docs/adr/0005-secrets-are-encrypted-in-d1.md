# 5. Secrets are encrypted in D1 and write-only

Status: accepted

`MASTER_KEY` is the only secret the Worker needs from its environment to be configured. Integration secrets and stream
keys are stored in D1 with AES-GCM. The additional authenticated data is the secret's name or the row's ID, so a
ciphertext copied to another row does not decrypt.

Integration secrets are never returned. Stream keys are shown as a hint (`…a9f2`); an admin can reveal one key at a time,
after a warning, through an endpoint that is never cached.

**Why.** An admin sets and rotates credentials in the dashboard without a deployment, and a database export leaks none
of them.
