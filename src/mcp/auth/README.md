# MCP authorization boundary

The first pass provides local stdio only, with one public-data health tool. Process launch permissions
control access; this is not university identity authentication. No remote MCP endpoint exists.

Before adding private-data tools or a remote transport: authenticate caller identity, validate token
issuer/audience/expiry, authorize PI/project scopes per call, enforce tool allowlists and rate limits,
and require approval independently of client/model instructions. Never forward client bearer tokens
to mail, academic, or model providers. Deny access by default.
