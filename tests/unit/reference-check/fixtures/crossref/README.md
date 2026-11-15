# Crossref response fixtures

Captured November 15, 2026 from the public Crossref REST API, without an API key
or contact address. These are engineering fixtures, not benchmark labels.

- `doi.json`: `https://api.crossref.org/works/10.1038%2Fnphys1170`
- `search.json`: `/works?query.bibliographic=measuring%20the%20wavefunction%20of%20a%20single%20photon&rows=5`

Only DOI, title, author, container-title, type and published fields are retained
inside the response message envelope. The capture projection represents absent
optional fields as null; the adapter normalizes these to unknown/empty metadata,
never invented values. Abstracts and paper text are excluded. Tests inject these
saved responses and make no network calls. Status failures and malformed bodies
in the tests are explicit synthetic fault injections.

Crossref bibliographic metadata is made available under CC0. API behavior and
pool limits: <https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication>.
Use one resolver instance per index/configuration so callers share its rate gate.
