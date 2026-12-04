# Proposed clipboard transport amendment

**Unagreed. The real-session observations do not match this amendment.** Consider only if native whole-reply download is unavailable and repeated checks in the actual research session show that whole-message Copy followed by the local saver changes only LF line endings to CRLF.

Before the first measured response, agree and pin the specific UI Copy action, clipboard saver, UTF-8 encoding and the single LF-to-CRLF transformation for all arms. Test both expected replies and retain the raw captures, counts, hashes, route and parser outcomes. Treat a missing or added final newline, changed escape, stripped fence, Unicode or BOM change, or any other content change as a capture failure. Preserve the first export and receipt even for failures.

For the synthetic amendment gate only, verify observed bytes equal the fixture bytes after replacing each LF that is not preceded by CR with CRLF. Compare exports of the same reply when a second route exists. Line endings are the sole prospective allowance. For measured replies, treat the raw clipboard UTF-8 export as the first capture, with the declared transformation recorded. Submit the captured CRLF bytes through the feeder. Preserve and hash relay response bytes and do not normalize any stored or submitted reply.

An earlier synthetic rehearsal in an isolated Windows profile observed LF-to-CRLF conversion on clipboard export. In the later session the files labeled as whole-message exports preserved LF and differed in fence bytes, but the Copy controls used in that session are unconfirmed. The exact-byte gate remains in force. See the [preflight findings](REAL-SESSION-CHECK.md#findings-from-preflight-01).
