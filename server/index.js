import { spawn } from 'node:child_process';
import QRCode from 'qrcode';
import { createApp, lanAddresses } from './app.js';

const app = createApp();
try {
  const port = await app.listen(Number(process.env.PORT) || 3000);
  const [first, ...rest] = lanAddresses().map(a => `http://${a}:${port}`);
  console.log('\n  KISTENKRACH läuft!\n');
  if (first) {
    console.log('  Handys (gleiches WLAN):  ' + first);
    for (const u of rest) console.log('  oder:                    ' + u);
    console.log('\n' + await QRCode.toString(first, { type: 'terminal', small: true }));
  } else console.log('  Kein WLAN gefunden. Bitte den Laptop mit dem WLAN verbinden und neu starten.');
  console.log(`  Dieser Laptop:           http://localhost:${port}`);
  console.log('  Beenden mit Strg + C\n');
  // Der Starter kennt den Port nicht, denn ist er belegt, nimmt listen() den nächsten freien.
  if (process.env.OPEN_BROWSER) spawn('open', [`http://localhost:${port}`], { stdio: 'ignore' }).on('error', () => {});
} catch (e) {
  console.error('Der Server konnte nicht starten:', e.message);
  process.exit(1);
}
