import type { FastifyInstance } from 'fastify';

export const publicationContact = 'jianysamara@gmail.com';
const escape = (value: string) =>
  value.replace(
    /[&<>"']/gu,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

export function registerPublicationRoutes(
  app: FastifyInstance,
  options: {
    origin: string;
    domainChallenge?: string;
    policyApproved?: boolean;
    backupRetentionDays?: number;
    logRetentionDays?: number;
  },
) {
  if (
    options.domainChallenge !== undefined &&
    !/^[\x21-\x7e]{1,512}$/u.test(options.domainChallenge)
  )
    throw new Error('INVALID_PUBLICATION_CONFIGURATION');
  if (
    options.policyApproved &&
    (options.backupRetentionDays === undefined ||
      options.logRetentionDays === undefined)
  )
    throw new Error('INVALID_PUBLICATION_CONFIGURATION');
  const publicOrigin = new URL(options.origin).origin;
  const origin = escape(publicOrigin);
  const email = publicationContact;
  const policyDate = options.policyApproved
    ? 'Effective December 4, 2026'
    : 'Draft prepared December 4, 2026';
  const layout = (title: string, content: string) =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} | RAi</title><style>body{font:17px/1.65 system-ui,sans-serif;color:#173044;background:#f7fafc;margin:0}main,nav,footer{max-width:760px;margin:auto;padding:24px}nav,footer{display:flex;gap:20px;flex-wrap:wrap}a{color:#174e7a}h1{font-size:2.2rem;line-height:1.2}h2{font-size:1.3rem;margin-top:32px}.notice{padding:16px;border-left:4px solid #ad7a18;background:#fff5dd}li{margin:10px 0}code{overflow-wrap:anywhere}small{font-size:.9rem}</style></head><body><nav aria-label="Main"><a href="/about">RAi</a><a href="/get-started">Get started</a><a href="/projects">My projects</a><a href="/support">Support</a></nav><main>${options.policyApproved !== true ? '<p class="notice">Publication preparation: these policies are drafts. Public-directory release is pending.</p>' : ''}<h1>${escape(title)}</h1>${content}</main><footer><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="https://github.com/Jiany-S/rai-public-samples">Sample manuscripts</a><small>RAi · <a href="mailto:${email}">${email}</a></small></footer></body></html>`;
  const retention = (days: number | undefined, kind: string) =>
    days === undefined
      ? `The operator has not yet confirmed the maximum ${kind} retention interval. Public release remains pending this disclosure.`
      : `The operator-declared retention interval for RAi-managed ${kind} copies is ${days} days. Provider-managed records and copies follow the provider disclosures; dashboard visibility alone does not establish permanent deletion.`;
  const pages: Record<string, [string, string]> = {
    '/about': [
      'Review manuscript citations with evidence',
      '<p>RAi works with ChatGPT to inspect citation gaps and source support. It keeps exact passages, evidence, coverage and researcher decisions together.</p><ol><li>Select a manuscript PDF or LaTeX project ZIP.</li><li>Inspect findings, source passages and proposed citations.</li><li>Accept, reject or leave a concern unresolved, then download the result.</li></ol><p>LaTeX exports contain accepted source changes. PDF mode produces page-anchored recommendations and preserves the original PDF. ChatGPT supplies the reasoning; RAi adds no hidden backend model calls.</p><p>Findings are proposals. Coverage is bounded and sources can be unavailable. Citation correctness and literature completeness are not guaranteed. You remain responsible for the final manuscript.</p><p><a href="/get-started">Connect RAi and begin</a></p>',
    ],
    '/get-started': [
      'Get started',
      `<p>You do not need the repository to use the hosted service.</p><ol><li>In ChatGPT on the web, open Plugins and add a custom MCP server if available to your account. Older interfaces use Apps and Developer Mode.</li><li>Use <code>${origin}/mcp</code>, OAuth and the pre-registered client <code>tpc_apwajPFcdV16frGxPbGt36</code>. This staging public client uses PKCE and no client secret.</li><li>Sign in with your own staging identity and consent, then install and select RAi in a new conversation.</li><li>Ask to open the citation-review panel, select a small manuscript ZIP or PDF, and review and save a decision.</li></ol><p>A Plus account completed a staging engineering test: custom installation, review with an uploaded supporting paper, saved decisions, reopen in a new conversation and download of an accepted citation change. Account/workspace permissions can restrict custom installation, and this does not establish access for every Plus account or public-directory approval. These instructions use the current staging registration; a published installation will supply its reviewed configuration.</p><p>For sign-in help contact <a href="mailto:${email}">${email}</a>. Keep credentials and private drafts out of public issues.</p>`,
    ],
    '/privacy': [
      'Privacy notice',
      `<p>${policyDate}. Operator and privacy contact: Jiany Samara, <a href="mailto:${email}">${email}</a>.</p><h2>Information and purpose</h2><p>RAi processes files you select, project titles, extracted manuscript/source text, source identifiers, explicit searches, proposed corrections and saved decisions. It stores an identity-provider issuer/subject mapping and connection/session records to keep work private to its owner. This supports your requested review, progress, exports, authentication and service operation.</p><h2>Recipients</h2><p>Railway hosts the service and PostgreSQL; Auth0 handles sign-in, including Google when selected. OpenAI processes conversations and tool data within ChatGPT under your OpenAI settings and terms. Explicit source lookups can send search terms or source identifiers to configured scholarly metadata and publisher services. Avoid unnecessary confidential text in searches.</p><p>RAi does not sell manuscript data, use it for advertising, or run a backend model to train on it. Your ChatGPT data settings are separate.</p><h2>Retention</h2><p>Content and saved reviews remain until you delete the project or request deletion. Project deletion removes original bytes, extracted content, supporting papers, checkpoints and native review state from active storage. Minimal identifiers, hashes and deletion markers remain to prevent stale access. Removing RAi from ChatGPT alone does not delete a project.</p><p>${retention(options.backupRetentionDays, 'backup')} ${retention(options.logRetentionDays, 'operational log')}</p><h2>Controls and requests</h2><p>Download results, delete owned projects in the hub, or revoke a connection. For account/identity deletion, access requests or privacy questions email the operator. We verify ownership before acting. Do not send manuscripts or credentials in the initial request.</p><h2>Logs and cookies</h2><p>Application logs use bounded operational fields and static errors rather than manuscript or token contents. Hosting and identity services may also process request metadata such as IP addresses and timestamps. Session and login cookies support authentication and request protection. This site adds no advertising analytics.</p><p>Material changes will be reflected here. Contact the operator for the current hosting and identity-provider retention disclosures.</p>`,
    ],
    '/terms': [
      'Terms of use',
      `<p>${policyDate}. RAi is operated by Jiany Samara. Contact <a href="mailto:${email}">${email}</a>.</p><p>Upload only documents and sources you are authorized to process and share with connected services. You retain your rights in your documents. RAi processes selected content to provide the requested review, saved results and exports as described in the privacy notice.</p><p>Researcher judgment is required. A source match, quoted passage or model recommendation does not establish citation correctness or publication readiness. Verify changes before using them. RAi does not provide academic, legal or editorial certification.</p><p>Do not expose another person's data, bypass access controls or violate applicable service terms. Exports are copies; RAi does not publish manuscripts or automatically write changes to Overleaf or GitHub.</p><p>The source software uses the <a href="https://opensource.org/license/mit">MIT License</a>, including its warranty disclaimer. The hosted service is provided as available with storage, file-size and review limits. OpenAI, Auth0 and other connected services have separate terms.</p><p>You can stop using RAi and delete owned projects. Contact the operator for account deletion or service questions.</p>`,
    ],
    '/support': [
      'Support',
      `<p>Email <a href="mailto:${email}">${email}</a> for sign-in problems, privacy requests and private security reports.</p><p>For a reproducible bug, email the operation, time, static error code and whether it repeats. Keep manuscripts, source passages, account identifiers, cookies and credentials out of the initial report.</p><p>An import is not a completed review. Check assessed coverage, unresolved findings and saved-state confirmation before downloading. An interrupted transfer or failed save needs an explicit retry; a chat message alone does not prove a saved result.</p>`,
    ],
  };
  if (publicOrigin !== 'https://web-production-95553.up.railway.app')
    pages['/get-started'] = [
      'Get started',
      `<p>Use this deployment's reviewed RAi installation in ChatGPT. Its installation configuration supplies the OAuth registration for this service.</p><p>Service endpoint: <code>${origin}/mcp</code>.</p><p>Manual OAuth client settings have not been published for this deployment. Ask the operator for its reviewed settings before creating a custom connection.</p><p>Contact <a href="mailto:${email}">${email}</a> for connection help. Keep credentials and private drafts out of public issues.</p>`,
    ];
  for (const [path, [title, content]] of Object.entries(pages))
    app.get(path, async (_request, reply) =>
      reply
        .type('text/html; charset=utf-8')
        .header('cache-control', 'no-store')
        .header(
          'content-security-policy',
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        )
        .header('x-content-type-options', 'nosniff')
        .send(layout(title, content)),
    );
  if (options.domainChallenge !== undefined)
    app.get('/.well-known/openai-apps-challenge', async (_request, reply) =>
      reply
        .type('text/plain; charset=utf-8')
        .header('cache-control', 'no-store')
        .header('x-content-type-options', 'nosniff')
        .send(options.domainChallenge),
    );
}
