import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './app/App';
import { createAccount, deviceStores } from './app/createAccount';
import { markPlatform } from './platform/device';

markPlatform();

const root = createRoot(document.getElementById('root')!);
// The device's stores are chosen first (files and the keychain in the installed app), and a signed-in
// learner's simulation is read before the first page, so nothing flashes the guest one.
void deviceStores()
  .then(async (stores) => {
    const account = createAccount(stores);
    await account.ready;
    return account;
  })
  .then((account) => root.render(
    <StrictMode>
      <App account={account} />
    </StrictMode>,
  ))
  .catch((error: unknown) => {
    // Nothing else can show a message this early. Plain text, no React: whatever failed may be React itself.
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.style.cssText = 'font: 16px system-ui, sans-serif; margin: 2rem; max-width: 40rem';
    message.textContent = `Finance Sandbox could not start. Close the app and open it again. (${error instanceof Error ? error.message : String(error)})`;
    document.getElementById('root')!.replaceChildren(message);
  });
