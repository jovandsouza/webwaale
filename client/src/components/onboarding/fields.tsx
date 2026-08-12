import { Plus, Trash2 } from 'lucide-react';
import {
  REFERENCE_TYPES,
  getPath,
  type Answers,
  type FieldDef,
  type PackageId,
  type ServiceItem,
} from '../../lib/onboarding/schema';
import ColorPicker from './ColorPicker';
import AssetUploader, { type UploadedAsset } from './AssetUploader';

interface FieldRendererProps {
  field: FieldDef;
  answers: Answers;
  pkg: PackageId;
  onSet: (path: string, value: unknown) => void;
  token?: string;
  assets?: UploadedAsset[];
  onAssetsChange?: (assets: UploadedAsset[]) => void;
}

function ToggleField({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="ob-toggle">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="ob-toggle-track" aria-hidden="true" />
      <span className="ob-toggle-label">{label}</span>
    </label>
  );
}

function TagList({ value, onChange, placeholder, maxItems }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; maxItems?: number }) {
  const add = (raw: string) => {
    const tag = raw.trim().replace(/\s+/g, ' ');
    if (!tag) return;
    const next = value.includes(tag) ? value : [...value, tag];
    if (!maxItems || next.length <= maxItems) onChange(next);
  };
  return (
    <div className="ob-tags">
      <div className="ob-tags-chips">
        {value.map((tag) => (
          <span key={tag} className="ob-tag-chip">
            {tag}
            <button type="button" onClick={() => onChange(value.filter((t) => t !== tag))} aria-label={`Remove ${tag}`}>
              ×
            </button>
          </span>
        ))}
      </div>
      <input
        type="text"
        className="field-input ob-tag-input"
        placeholder={placeholder ?? 'Type and press Enter'}
        disabled={(maxItems ?? Infinity) <= value.length}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(e.currentTarget.value);
            e.currentTarget.value = '';
          }
          if (e.key === ',' || e.key === 'Tab') {
            e.preventDefault();
            add(e.currentTarget.value);
            e.currentTarget.value = '';
          }
        }}
        onBlur={(e) => {
          add(e.currentTarget.value);
          e.currentTarget.value = '';
        }}
      />
    </div>
  );
}

function CheckboxGroup({ value, onChange, options }: { value: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[] }) {
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div className="ob-check-group">
      {options.map((opt) => (
        <label key={opt.value} className="ob-check-chip">
          <input type="checkbox" checked={value.includes(opt.value)} onChange={() => toggle(opt.value)} />
          <span>{opt.label}</span>
        </label>
      ))}
    </div>
  );
}

function MultiSelect({ value, onChange, options }: { value: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[] }) {
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div className="ob-check-group">
      {options.map((opt) => (
        <label key={opt.value} className={`ob-check-chip ${value.includes(opt.value) ? 'checked' : ''}`}>
          <input type="checkbox" checked={value.includes(opt.value)} onChange={() => toggle(opt.value)} />
          <span>{opt.label}</span>
        </label>
      ))}
    </div>
  );
}

const SERVICE_FIELDS: { key: keyof Omit<ServiceItem, never>; label: string; placeholder?: string; textarea?: boolean }[] = [
  { key: 'name', label: 'Service name', placeholder: 'e.g. Birthday cakes' },
  { key: 'description', label: 'Description', textarea: true, placeholder: 'What does this service include?' },
  { key: 'pricing', label: 'Pricing (if any)', placeholder: 'e.g. From ₹500' },
  { key: 'benefits', label: 'Benefits', textarea: true, placeholder: 'Why should customers choose this?' },
  { key: 'process', label: 'How it works (process)', textarea: true, placeholder: 'e.g. Choose design → confirm → delivered in 2 days' },
  { key: 'cta', label: 'Button text', placeholder: 'e.g. Order now' },
];

function ServicesEditor({ value, onChange }: { value: ServiceItem[]; onChange: (v: ServiceItem[]) => void }) {
  const update = (index: number, key: string, val: string) => {
    onChange(value.map((s, i) => (i === index ? { ...s, [key]: val } : s)));
  };
  const add = () => onChange([...value, { name: '', description: '', pricing: '', benefits: '', process: '', cta: '' }]);
  return (
    <div className="ob-services">
      {value.map((svc, index) => (
        <div className="ob-service-card" key={index}>
          <div className="ob-service-head">
            <span>Service {index + 1}</span>
            <button type="button" className="ob-icon-btn ob-danger" onClick={() => onChange(value.filter((_, i) => i !== index))} aria-label="Remove service">
              <Trash2 size={15} />
            </button>
          </div>
          {SERVICE_FIELDS.map((fld) => (
            <label className="form-field" key={fld.key}>
              <span className="ob-service-label">{fld.label}</span>
              {fld.textarea ? (
                <textarea
                  className="field-input"
                  rows={2}
                  maxLength={1000}
                  value={svc[fld.key]}
                  placeholder={fld.placeholder}
                  onChange={(e) => update(index, fld.key, e.target.value)}
                />
              ) : (
                <input
                  type="text"
                  className="field-input"
                  maxLength={200}
                  value={svc[fld.key]}
                  placeholder={fld.placeholder}
                  onChange={(e) => update(index, fld.key, e.target.value)}
                />
              )}
            </label>
          ))}
        </div>
      ))}
      {value.length < 12 && (
        <button type="button" className="ob-chip-btn" onClick={add}>
          <Plus size={14} /> Add a service
        </button>
      )}
    </div>
  );
}

function ReferencesEditor({ value, onChange }: { value: { url: string; type: string; likes: string }[]; onChange: (v: { url: string; type: string; likes: string }[]) => void }) {
  const update = (index: number, key: string, val: string) => {
    onChange(value.map((r, i) => (i === index ? { ...r, [key]: val } : r)));
  };
  const add = () => onChange([...value, { url: '', type: 'love', likes: '' }]);
  return (
    <div className="ob-references">
      {value.map((ref, index) => (
        <div className="ob-reference-card" key={index}>
          <div className="ob-reference-row">
            <select
              className="field-input"
              value={ref.type}
              onChange={(e) => update(index, 'type', e.target.value)}
              aria-label="Reference type"
            >
              {REFERENCE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <input
              type="url"
              className="field-input"
              placeholder="Paste the link (https://…)"
              value={ref.url}
              maxLength={500}
              onChange={(e) => update(index, 'url', e.target.value)}
              aria-label="Reference URL"
            />
            <button type="button" className="ob-icon-btn ob-danger" onClick={() => onChange(value.filter((_, i) => i !== index))} aria-label="Remove reference">
              <Trash2 size={15} />
            </button>
          </div>
          <textarea
            className="field-input"
            rows={2}
            maxLength={1000}
            placeholder="What specifically do you like (or dislike) about it?"
            value={ref.likes}
            onChange={(e) => update(index, 'likes', e.target.value)}
            aria-label="What you like about this reference"
          />
        </div>
      ))}
      {value.length < 10 && (
        <button type="button" className="ob-chip-btn" onClick={add}>
          <Plus size={14} /> Add a reference
        </button>
      )}
    </div>
  );
}

export default function FieldRenderer({ field, answers, pkg, onSet, token, assets, onAssetsChange }: FieldRendererProps) {
  const value = getPath(answers, field.key) as unknown;
  const set = (v: unknown) => onSet(field.key, v);

  switch (field.type) {
    case 'text':
      return (
        <input
          type="text"
          className="field-input"
          value={typeof value === 'string' ? value : ''}
          maxLength={300}
          placeholder={field.placeholder}
          onChange={(e) => set(e.target.value)}
        />
      );
    case 'textarea':
      return (
        <textarea
          className="field-input"
          rows={field.help ? 4 : 3}
          maxLength={5000}
          placeholder={field.placeholder}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => set(e.target.value)}
        />
      );
    case 'select':
      return (
        <select className="field-input" value={typeof value === 'string' ? value : ''} onChange={(e) => set(e.target.value)}>
          <option value="">Please choose…</option>
          {(field.options ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      );
    case 'toggle':
      return <ToggleField value={Boolean(value)} onChange={(v) => set(v)} label={field.label} />;
    case 'radio':
      return (
        <div className="ob-radio-group">
          {(field.options ?? []).map((opt) => (
            <label key={opt.value} className={`ob-radio-chip ${value === opt.value ? 'checked' : ''}`}>
              <input type="radio" name={field.key} checked={value === opt.value} onChange={() => set(opt.value)} />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      );
    case 'tags':
      return (
        <TagList
          value={Array.isArray(value) ? (value as string[]) : []}
          onChange={(v) => set(v)}
          placeholder={field.placeholder}
          maxItems={field.maxItems}
        />
      );
    case 'multiselect':
      return (
        <MultiSelect
          value={Array.isArray(value) ? (value as string[]) : []}
          onChange={(v) => set(v)}
          options={field.options ?? []}
        />
      );
    case 'checkboxGroup':
      return (
        <CheckboxGroup
          value={Array.isArray(value) ? (value as string[]) : []}
          onChange={(v) => set(v)}
          options={field.options ?? []}
        />
      );
    case 'colors': {
      const colors = Array.isArray(value) ? (value as Answers['branding']['colors']) : [];
      return <ColorPicker colors={colors} onChange={(v) => set(v)} packageId={pkg} />;
    }
    case 'services': {
      const services = Array.isArray(value) ? (value as ServiceItem[]) : [];
      return <ServicesEditor value={services} onChange={(v) => set(v)} />;
    }
    case 'references': {
      const refs = Array.isArray(value) ? (value as Answers['references']) : [];
      return <ReferencesEditor value={refs} onChange={(v) => set(v)} />;
    }
    case 'logoUpload':
    case 'assetUpload':
      return token ? (
        <AssetUploader
          token={token}
          kind={field.type === 'logoUpload' ? 'logo' : 'asset'}
          assets={assets ?? []}
          onChange={onAssetsChange ?? (() => undefined)}
          maxFiles={field.type === 'logoUpload' ? 1 : (field.maxItems ?? 11)}
        />
      ) : null;
    default:
      return null;
  }
}
