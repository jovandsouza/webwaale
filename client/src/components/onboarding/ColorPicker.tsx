import { Plus, Trash2 } from 'lucide-react';
import {
  COLOR_ROLES,
  STYLE_PRESETS,
  type BrandColor,
  type PackageId,
} from '../../lib/onboarding/schema';

/** Converts a #rrggbb hex to {r,g,b} or null. */
function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const value = parseInt(m[1], 16);
  return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff };
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
    }
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function normalizeHex(value: string): string {
  const clean = value.trim().replace(/[^0-9a-fA-F]/g, '');
  if (clean.length === 3) return `#${clean.split('').map((c) => c + c).join('')}`;
  if (clean.length >= 6) return `#${clean.slice(0, 6)}`;
  return '';
}

interface ColorPickerProps {
  colors: BrandColor[];
  onChange: (colors: BrandColor[]) => void;
  packageId: PackageId;
}

export default function ColorPicker({ colors, onChange, packageId }: ColorPickerProps) {
  const setColor = (index: number, patch: Partial<BrandColor>) => {
    const next = colors.map((c, i) => (i === index ? { ...c, ...patch } : c));
    onChange(next);
  };

  const addRole = (role: BrandColor['role']) => {
    if (colors.some((c) => c.role === role)) return;
    const presets: Record<string, string> = { primary: '#C1440E', secondary: '#8A5A2B', accent: '#E8A33D', background: '#FAF7F1', text: '#1D1A14' };
    onChange([...colors, { role, hex: presets[role] ?? '#C1440E' }]);
  };

  const remove = (index: number) => onChange(colors.filter((_, i) => i !== index));

  const applyPreset = (palette: BrandColor[]) => {
    // Keep all roles the user may have set; merge preset colours in.
    const merged = [...palette];
    for (const c of colors) {
      if (!merged.some((m) => m.role === c.role)) merged.push(c);
    }
    onChange(merged);
  };

  const remainingRoles = COLOR_ROLES.filter((r) => !colors.some((c) => c.role === r.role));

  return (
    <div className="ob-color-picker">
      {colors.length === 0 && (
        <p className="ob-color-empty">Pick at least a primary colour below — or use one of the ready-made palettes.</p>
      )}

      {colors.map((color, index) => {
        const rgb = hexToRgb(color.hex);
        const hsl = rgb ? rgbToHsl(rgb.r, rgb.g, rgb.b) : null;
        const roleLabel = COLOR_ROLES.find((r) => r.role === color.role)?.label ?? color.role;
        return (
          <div className="ob-color-row" key={`${color.role}-${index}`}>
            <label className="ob-color-swatch" style={{ background: color.hex }} title={color.hex}>
              <input
                type="color"
                value={hexToRgb(color.hex) ? color.hex : '#C1440E'}
                onChange={(e) => setColor(index, { hex: e.target.value })}
                aria-label={`Pick ${roleLabel} colour`}
              />
            </label>
            <div className="ob-color-meta">
              <span className="ob-color-role">{roleLabel}</span>
              <span className="ob-color-codes">
                HEX <code>{color.hex}</code>
                {rgb && (
                  <>
                    {' '}
                    · RGB {rgb.r},{rgb.g},{rgb.b} · HSL {hsl?.h}° {hsl?.s}% {hsl?.l}%
                  </>
                )}
              </span>
            </div>
            <input
              type="text"
              className="ob-color-hex"
              value={color.hex}
              maxLength={7}
              aria-label={`${roleLabel} HEX code`}
              onChange={(e) => {
                const normalized = normalizeHex(e.target.value);
                if (normalized) setColor(index, { hex: normalized });
              }}
              spellCheck={false}
            />
            {colors.length > 1 && (
              <button type="button" className="ob-icon-btn ob-danger" onClick={() => remove(index)} aria-label={`Remove ${roleLabel}`}>
                <Trash2 size={15} />
              </button>
            )}
          </div>
        );
      })}

      {remainingRoles.length > 0 && (
        <div className="ob-color-add">
          {remainingRoles.map((role) => (
            <button type="button" className="ob-chip-btn" key={role.role} onClick={() => addRole(role.role)}>
              <Plus size={13} /> Add {role.label.toLowerCase()}
            </button>
          ))}
        </div>
      )}

      <div className="ob-color-presets">
        <span className="ob-color-presets-label">Or start from a ready palette:</span>
        <div className="ob-color-preset-row">
          {STYLE_PRESETS.map((preset) => (
            <button
              type="button"
              key={preset.name}
              className="ob-color-preset"
              onClick={() => applyPreset(preset.colors)}
              title={preset.name}
            >
              <span className="ob-color-preset-swatches">
                {preset.colors.map((c) => (
                  <i key={c.role} style={{ background: c.hex }} />
                ))}
              </span>
              <span className="ob-color-preset-name">{preset.name}</span>
            </button>
          ))}
        </div>
      </div>

      {packageId === 'essential' && (
        <p className="ob-field-hint">Tip: two colours (primary + accent) are enough for a clean professional look.</p>
      )}
    </div>
  );
}
