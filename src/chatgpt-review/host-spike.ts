import { App } from '@modelcontextprotocol/ext-apps';

const root = document.getElementById('root');
if (!root) throw new Error('REVIEW_UI_ROOT_MISSING');
const title = document.createElement('h1');
title.textContent = 'RAi citation review';
const message = document.createElement('p');
message.textContent =
  'Attach a manuscript PDF or LaTeX project ZIP, or provide a public GitHub repository.';
const status = document.createElement('p');
status.setAttribute('role', 'status');
status.textContent = 'Connecting to ChatGPT…';
const explanation = document.createElement('p');
explanation.textContent =
  'This connection check is read-only. No manuscript has been reviewed.';
const download = document.createElement('button');
download.type = 'button';
download.textContent = 'Download connection check';
download.disabled = true;
root.append(title, message, status, explanation, download);

const app = new App({ name: 'RAi citation review', version: '1.0.0' }, {});
let downloadUrl: string | undefined;
app.ontoolresult = (result) => {
  const probe = result._meta?.hostProbe;
  if (typeof probe === 'object' && probe !== null && 'downloadUrl' in probe) {
    const candidate = probe.downloadUrl;
    if (typeof candidate === 'string' && candidate.startsWith('https://'))
      downloadUrl = candidate;
  }
};
download.addEventListener('click', () => {
  void (async () => {
    download.disabled = true;
    try {
      if (app.getHostCapabilities()?.downloadFile) {
        const result = await app.downloadFile({
          contents: [
            {
              type: 'resource',
              resource: {
                uri: 'file:///rai-chatgpt-connection.txt',
                mimeType: 'text/plain',
                text: 'RAi ChatGPT connection check. No manuscript review was run.\n',
              },
            },
          ],
        });
        status.textContent = result.isError
          ? 'The host did not complete this download.'
          : 'The host handled the connection-check download.';
      } else if (downloadUrl) {
        await app.openLink({ url: downloadUrl });
        status.textContent =
          'Opened a direct file download. This host did not advertise in-chat downloads.';
      } else {
        status.textContent = 'This host has no available download method.';
      }
    } catch {
      status.textContent = 'The download could not be completed. Try again.';
    } finally {
      download.disabled = false;
    }
  })();
});
void app.connect().then(
  () => {
    status.textContent = app.getHostCapabilities()?.downloadFile
      ? 'Connected. ChatGPT advertises host-mediated file downloads.'
      : 'Connected. Host-mediated file downloads are not advertised.';
    download.disabled = false;
  },
  () => {
    status.textContent = 'Could not connect to the ChatGPT app bridge.';
  },
);
