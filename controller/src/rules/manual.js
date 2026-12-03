// Checks a person performs and records. Until recorded they are NOT_TESTED,
// so the final assessment can never come out clean without them.

import { finding } from './checks.js';

export const MANUAL_CHECKS = [
  // Apple Diagnostics (restart checkpoint)
  { id: 'diagnostics.apple', area: 'Apple Diagnostics', name: 'Apple Diagnostics result', critical: true,
    method: 'MANUAL_DIAGNOSTIC_ENTRY', value_label: 'Reference code (e.g. ADP000)',
    help: 'Shut down. Press and hold the power button until startup options appear, release, then press and hold Command-D. Record the reference code shown at the end.' },

  // Ownership (seller-assisted, after erase)
  { id: 'ownership.setup_clean', area: 'Ownership', name: 'Erased and set up cleanly', critical: true, method: 'MANUAL',
    help: 'Seller signs out of their Apple Account and turns off Find My, then erases the Mac (Erase All Content and Settings). Connect to the internet during setup. PASS only if setup finishes without asking for the previous owner\'s Apple Account and without a Remote Management screen.' },

  // Identity
  { id: 'identity.chassis_serial', area: 'Identity', name: 'Serial on chassis matches macOS', critical: false, method: 'MANUAL',
    help: 'Compare the serial printed on the underside with the one macOS reports.' },
  { id: 'identity.coverage', area: 'Identity', name: 'Apple coverage lookup', critical: false, method: 'EXTERNAL_LOOKUP',
    link: 'https://checkcoverage.apple.com/',
    help: 'Check that Apple recognises the serial and the model matches. Supporting evidence only: it does not prove ownership or Activation Lock status.' },
  { id: 'identity.parts_service', area: 'Identity', name: 'Parts & Service history', critical: false, method: 'MANUAL',
    help: 'System Settings → General → About → Parts & Service (macOS Tahoe 26+, appears only if a repair was detected). No entry on Tahoe: PASS. Older macOS: leave NOT TESTED. "Unknown" part: WARNING. "Unverified" logic board: FAIL.' },

  // Physical inspection
  { id: 'physical.display', link: './tests/', link_label: 'Open hardware test pages', area: 'Physical', name: 'Display', critical: true, method: 'MANUAL',
    help: 'Full-screen black, white, red, green, blue and grey: dead or stuck pixels, backlight bleed, uniformity, discolouration, flicker, image retention, coating damage, cracks.' },
  { id: 'physical.keyboard', link: './tests/', link_label: 'Open hardware test pages', area: 'Physical', name: 'Keyboard and backlight', critical: false, method: 'MANUAL',
    help: 'Every key registers once, nothing sticky or repeating, backlight works.' },
  { id: 'physical.trackpad', link: './tests/', link_label: 'Open hardware test pages', area: 'Physical', name: 'Trackpad', critical: false, method: 'MANUAL',
    help: 'Tracking, click across the whole surface, Force Touch, multi-touch gestures.' },
  { id: 'physical.touch_id', area: 'Physical', name: 'Touch ID', critical: false, method: 'MANUAL',
    help: 'Enrol a finger and unlock with it; power button responds.' },
  { id: 'physical.audio', link: './tests/', link_label: 'Open hardware test pages', area: 'Physical', name: 'Speakers, microphone, headphone jack', critical: false, method: 'MANUAL',
    help: 'Left and right speakers separately, no distortion at high volume; record a voice memo; headphones work.' },
  { id: 'physical.camera', area: 'Physical', name: 'Camera', critical: false, method: 'MANUAL',
    help: 'Open Photo Booth: image is clear, green light on.' },
  { id: 'physical.ports', area: 'Physical', name: 'Ports', critical: false, method: 'MANUAL',
    help: 'Charge through each Thunderbolt port and MagSafe; HDMI to a display if possible; SD card reader.' },
  { id: 'physical.wireless', area: 'Physical', name: 'Wi-Fi and Bluetooth', critical: false, method: 'MANUAL',
    help: 'Joins Wi-Fi and loads pages; pairs a Bluetooth device.' },
  { id: 'physical.chassis', area: 'Physical', name: 'Chassis, hinge and screws', critical: false, method: 'MANUAL',
    help: 'Dents, cracks, uneven gaps, loose or wobbly hinge, stripped or missing screws, signs of opening.' },
  { id: 'physical.liquid', area: 'Physical', name: 'Signs of liquid damage', critical: false, method: 'MANUAL',
    help: 'Residue or corrosion around ports, keyboard and speaker grilles, sticky keys.' },
  { id: 'physical.charger', area: 'Physical', name: 'Charger and cable', critical: false, method: 'MANUAL',
    help: 'Genuine adapter of the right wattage; cable undamaged; charges the Mac.' },
];

// ADP000 is the only code that means "no issues found".
export function classifyDiagnosticCode(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return null;
  if (c === 'ADP000') return { result: 'PASS', explanation: 'Apple Diagnostics found no issues. This is not proof of complete hardware health.' };
  if (/^[A-Z]{2,4}\d{3}$/.test(c)) return { result: 'FAIL', explanation: `Apple Diagnostics reported ${c}. Look the code up on Apple's reference code list before deciding.` };
  return { result: 'WARNING', explanation: `Unrecognised code "${c}". Investigate manually.` };
}

export function evaluateManual(entries) {
  return MANUAL_CHECKS.map((c) => {
    const e = entries[c.id];
    if (!e || !e.result || e.result === 'NOT_TESTED') {
      return finding(c.id, c.area, c.name, {
        result: 'NOT_TESTED', critical: c.critical, method: c.method,
        explanation: 'Not recorded yet.', action: c.help,
      });
    }
    let result = e.result;
    let explanation = e.notes || 'Recorded by the operator.';
    if (c.id === 'diagnostics.apple' && e.value) {
      const cls = classifyDiagnosticCode(e.value);
      if (cls) { result = cls.result; explanation = cls.explanation + (e.notes ? ` Notes: ${e.notes}` : ''); }
    }
    return finding(c.id, c.area, c.name, {
      result, critical: c.critical, method: c.method, parsed: e.value || null, explanation,
      action: result === 'PASS' ? '' : c.help, timestamp: e.recorded_at,
    });
  });
}
