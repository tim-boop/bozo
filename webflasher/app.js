/* Populates the release picker and hands esp-web-tools a manifest for the
 * chosen firmware.
 *
 * The manifest is built at runtime and passed as a blob URL: one firmware file
 * per release, so a static manifest can't point at a moving target. Part paths
 * are made absolute because a relative path can't resolve against a blob: URL.
 *
 * Bins are served from this same origin (the Pages site), never the GitHub
 * release asset: release assets send no CORS header, so the browser can't fetch
 * them here. tools/build_flasher_site.py copies them in at deploy time. */

const INDEX_URL = './firmware/index.json';
const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function spineLabel(d = new Date()) {
  return `${DAYS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
}

async function main() {
  const spine = document.querySelector('.glyph-spine-text');
  if (spine) spine.textContent = spineLabel();

  await customElements.whenDefined('esp-web-install-button');

  const button = document.querySelector('#flash');
  const select = document.querySelector('#release');
  const status = document.querySelector('#status');

  let releases = [];
  try {
    const res = await fetch(INDEX_URL, { cache: 'no-store' });
    if (res.ok) releases = await res.json();
  } catch {
    releases = [];
  }

  if (!Array.isArray(releases) || releases.length === 0) {
    status.textContent = 'No firmware releases are published yet.';
    select.disabled = true;
    return;
  }

  for (const rel of releases) {
    const opt = document.createElement('option');
    opt.value = rel.tag;
    opt.textContent = rel.tag + (rel.prerelease ? ' (pre-release)' : '') + ' — ' + rel.date;
    select.append(opt);
  }

  const apply = () => {
    const rel = releases.find((r) => r.tag === select.value);
    if (!rel) return;
    const manifest = {
      name: 'bozo',
      version: rel.tag,
      new_install_prompt_erase: true,
      builds: [{
        chipFamily: 'ESP32-C6',
        parts: [{ path: new URL(rel.file, document.baseURI).href, offset: 0 }],
      }],
    };
    button.manifest = URL.createObjectURL(
      new Blob([JSON.stringify(manifest)], { type: 'application/json' }),
    );
  };

  select.addEventListener('change', apply);
  apply();
}

main();
