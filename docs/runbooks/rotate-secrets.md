# Rotate secrets

| Secret                                      | How                                                                                                                        | Effect                                                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `JWT_PRIVATE_KEY_PEM` + `JWT_KEY_ID`        | New key pair with a NEW `JWT_KEY_ID`; restart API                                                                          | Everyone logs in again (15-min tokens + refresh fail) |
| `SESSION_SECRET` (admin)                    | New random 32+ chars; restart admin                                                                                        | All staff log in again                                |
| `OTP_HMAC_SECRET`                           | New value; restart                                                                                                         | Codes sent in the last 5 minutes stop working         |
| `DATA_ENCRYPTION_KEY`                       | **Do not just replace** — encrypted CNICs/codes would become unreadable. Needs a re-encryption script (ask the developer). | —                                                     |
| `CNIC_HMAC_SECRET`                          | Same: needs re-hashing of `cnic_hmac`; plan it                                                                             | —                                                     |
| Database / Redis / R2 / SMS / Firebase keys | Create the new key at the provider, update the `.env`, restart, then delete the old key                                    | —                                                     |

After any rotation: check `/health/ready`, log in to the app and the admin panel once.
