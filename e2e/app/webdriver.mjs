/**
 * Just enough of the W3C WebDriver protocol to drive the installed app through
 * tauri-driver, without a WebDriver library. Test tooling only.
 */
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'; // the W3C element reference key

export class Driver {
  constructor(base, sessionId) {
    this.base = base;
    this.sessionId = sessionId;
  }

  static async start(base, application) {
    const response = await request(base, 'POST', '/session', {
      capabilities: { alwaysMatch: { browserName: 'wry', 'tauri:options': { application } } },
    });
    return new Driver(base, response.sessionId);
  }

  send(method, path, body) {
    return request(this.base, method, `/session/${this.sessionId}${path}`, body);
  }

  /** Runs a function in the page; arguments and the result go through JSON. */
  run(fn, ...args) {
    return this.send('POST', '/execute/async', {
      script: `const done = arguments[arguments.length - 1]; Promise.resolve((${fn})(...Array.from(arguments).slice(0, -1))).then((v) => done({ ok: true, v }), (e) => done({ ok: false, e: String(e) }));`,
      args,
    }).then((r) => {
      if (!r.ok) throw new Error(`In the app: ${r.e}`);
      return r.v;
    });
  }

  /** Waits until `fn` returns something truthy in the page, and returns it. */
  async until(description, fn, ...args) {
    const deadline = Date.now() + 15_000;
    let last;
    while (Date.now() < deadline) {
      try {
        last = await this.run(fn, ...args);
        if (last) return last;
      } catch (error) {
        last = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error(`Timed out waiting for ${description} (last: ${last instanceof Error ? last.message : JSON.stringify(last)})`);
  }

  async find(xpath) {
    const deadline = Date.now() + 15_000;
    for (;;) {
      try {
        const found = await this.send('POST', '/element', { using: 'xpath', value: xpath });
        return found[ELEMENT];
      } catch (error) {
        if (Date.now() > deadline) throw new Error(`No element matches ${xpath}: ${error.message}`);
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
  }

  async click(xpath) {
    const id = await this.find(xpath);
    await this.send('POST', `/element/${id}/click`, {});
  }

  /** Types into the input whose visible label is `label`. */
  async type(label, text) {
    const id = await this.find(`//input[@id=//label[normalize-space()=${quote(label)}]/@for]`);
    await this.send('POST', `/element/${id}/clear`, {});
    await this.send('POST', `/element/${id}/value`, { text });
  }

  screenshot() {
    return this.send('GET', '/screenshot').then((b64) => Buffer.from(b64, 'base64'));
  }

  quit() {
    return this.send('DELETE', '');
  }
}

/** An XPath string literal for any text. */
export function quote(text) {
  if (!text.includes('"')) return `"${text}"`;
  if (!text.includes("'")) return `'${text}'`;
  return `concat(${text.split('"').map((part) => `"${part}"`).join(`, '"', `)})`;
}

async function request(base, method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${method} ${path}: ${json.value?.error ?? response.status} ${json.value?.message ?? ''}`);
  return json.value;
}
