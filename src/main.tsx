import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './app/App';
import { createAccount } from './app/createAccount';

const account = createAccount();
const root = createRoot(document.getElementById('root')!);
// A signed-in learner's simulation is read from the device before the first page, so nothing flashes the guest one.
void account.ready.then(() => root.render(
  <StrictMode>
    <App account={account} />
  </StrictMode>,
));
