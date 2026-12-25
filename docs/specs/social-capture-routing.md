# Social capture routing

How the extension recognizes a post permalink of X, Instagram or Threads, what it sends to Platform, and how it shows the result. The fleet side is `docs/specs/social-capture-lifecycle.md` of `ratatoskr-workspace`.

## Recognition

A URL selects a provider only when it uses `https`, its host is in this table, and its path matches the grammar that the provider's service accepts:

| Provider | Hosts | Path |
|---|---|---|
| `x` | `x.com`, `www.x.com`, `mobile.x.com`, `twitter.com`, `www.twitter.com`, `mobile.twitter.com` | `^/[A-Za-z0-9_]{1,15}/status/[0-9]{1,19}/?$` |
| `instagram` | `instagram.com`, `www.instagram.com` | `^/(?:[^/]+/)?(?:p\|reel\|reels\|tv)/[A-Za-z0-9_-]{1,64}/?$` |
| `threads` | `threads.net`, `www.threads.net`, `threads.com`, `www.threads.com` | `^/@[A-Za-z0-9._]{1,30}/post/[A-Za-z0-9_-]{1,128}/?$` |

- Every other URL is a plain URL capture without a social member. That includes a profile, an `http://` permalink, a look-alike host such as `threads.com.evil.example` or `nottwitter.com`, and an ID one character over its limit: a 20-digit X status, a 16-character X handle, a 31-character Threads handle, a 129-character or empty Threads code, or a 65-character Instagram shortcode.
- The original URL stays unchanged. Platform and the owning service canonicalize it.
- Recognition uses the URL alone. It reads no provider cookie, browser storage, page HTML, hidden API or provider session.

Tests: `tests/social-capture-routing.test.ts`.

## Submission

- A social capture uses `POST /v1/captures` with a `social` member next to the URL: `provider`, `acquisition: browser_extension`, `saved_authority: explicit_user_capture` and `captured_at`. It can also hold `text`; see [post-text-capture.md](post-text-capture.md). Platform sends it to the owning social service, not to article extraction.
- The URL, the idempotency key, the provenance and the text stay the same through every retry.
- The request holds no cookie, page markup, credential or claim about provider content. It never says that the capture is a native Saved item or bookmark.

Tests: `tests/social-capture-submission.test.ts`.

## Capture time

- `captured_at` is an RFC 3339 UTC time with a literal `Z`. It has no fraction when the sub-second part is zero; otherwise the trailing zeros of the fraction are removed. 120 milliseconds past the second ends in `.12Z`.
- A draft whose `capturedAt` has another form is rejected: `.120Z` and `.100Z` fail; `.12Z`, `.1Z` and a whole second pass.
- A stored value from an older build is rewritten into this form just before the request, so a queued `.120Z` goes out as `.12Z`.
- A stored value that is not a real UTC instant is a permanent capture error, and no request is sent.

Tests: `tests/wire-timestamp.test.ts`.

## Results

The extension reads these outcomes only from the closed codes of the Platform snapshot. It never infers one from other warning text or from a network error.

| Snapshot | What the popup shows |
|---|---|
| `failed` with `social.source.deleted` or `social.source.unavailable` | the source as unavailable, with the reason and whether a retry is available |
| `partially_succeeded` with a `social.post` result and the warning `social.linked_article.extraction_failed` | a partial result: the post is preserved, and the linked article failed |

Neither result is called completed. The preserved post alone gives no reader link: a link needs an analysis, as [article-capture-submission.md](article-capture-submission.md#terminal-results) says. The failed article is never shown as preserved social content. Retry appears only when Platform marks the result retryable.

Tests: `tests/social-operation-outcomes.test.ts`.
