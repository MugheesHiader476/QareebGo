# @qareebgo/api-client

Typed client for the QareebGo API, built directly on the shared Zod contracts in
`@qareebgo/shared` (no code generation). Used by the Android app.

- Validates request bodies before sending and responses after receiving (`CONTRACT_MISMATCH` otherwise).
- Sends `X-App-Version` (forced-update support).
- On 401 it refreshes the token once — shared by parallel requests — and retries; if the refresh is refused it
  clears the tokens and calls `onSessionEnded`. A refresh that fails only because there is no internet keeps
  the session.

```ts
const api = createApiClient({
	baseUrl,
	tokens: secureTokenStore,
	appVersion: '0.1.0',
	onSessionEnded,
});
await api.auth.requestOtp({ phone: '0300 1234567' });
```
