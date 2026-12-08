import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  CreateEndpointRequestDto,
  EndpointDto,
  ProviderType,
  UpdateEndpointRequestDto,
} from '../types';
import { getProviderBadgeClass } from '../utils/statusStyles';

interface PipelinesDrawerProps {
  isOpen: boolean;
  endpoints: EndpointDto[];
  onClose: () => void;
  onCreateEndpoint: (payload: CreateEndpointRequestDto) => Promise<EndpointDto>;
  onUpdateEndpoint: (id: number, payload: UpdateEndpointRequestDto) => Promise<EndpointDto>;
}

const PROVIDER_TYPES: ProviderType[] = ['mollie', 'hubspot', 'exact', 'stripe', 'generic'];

interface RevealedSecretState {
  slug: string;
  secret: string;
  source: 'created' | 'rotated';
}

async function copyTextWithFallback(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall back to hidden textarea selection below
  }

  try {
    const el = document.createElement('textarea');
    el.value = value;
    el.setAttribute('readonly', 'true');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(el);
    return copied;
  } catch {
    return false;
  }
}

interface EndpointRowEditorProps {
  endpoint: EndpointDto;
  isRotating: boolean;
  onSave: (id: number, payload: UpdateEndpointRequestDto) => Promise<EndpointDto>;
  onRotateSecret: (endpoint: EndpointDto) => Promise<void>;
}

function EndpointRowEditor({
  endpoint,
  isRotating,
  onSave,
  onRotateSecret,
}: EndpointRowEditorProps) {
  const [targetUrl, setTargetUrl] = useState(endpoint.targetUrl);
  const [maxRetries, setMaxRetries] = useState(String(endpoint.maxRetries));
  const [timeoutMs, setTimeoutMs] = useState(String(endpoint.timeoutMs));
  const [isActive, setIsActive] = useState(endpoint.isActive);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);

  const isDirty =
    targetUrl !== endpoint.targetUrl ||
    Number(maxRetries) !== endpoint.maxRetries ||
    Number(timeoutMs) !== endpoint.timeoutMs ||
    isActive !== endpoint.isActive;

  const handleSave = async () => {
    setRowError(null);
    const parsedRetries = Number(maxRetries);
    const parsedTimeout = Number(timeoutMs);

    if (!Number.isInteger(parsedRetries) || parsedRetries < 0 || parsedRetries > 20) {
      setRowError('maxRetries must be an integer between 0 and 20.');
      return;
    }
    if (!Number.isInteger(parsedTimeout) || parsedTimeout < 500 || parsedTimeout > 25000) {
      setRowError('timeoutMs must be an integer between 500 and 25000.');
      return;
    }

    setSaving(true);
    try {
      await onSave(endpoint.id, {
        targetUrl: targetUrl.trim(),
        maxRetries: parsedRetries,
        timeoutMs: parsedTimeout,
        isActive,
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Failed to update pipeline');
    } finally {
      setSaving(false);
    }
  };

  const handleRotateClick = async () => {
    setRowError(null);
    try {
      await onRotateSecret(endpoint);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Failed to rotate signing secret');
    }
  };

  return (
    <div className="brutal-card bg-white p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-1.5 py-0.5 text-[10px] ${getProviderBadgeClass(endpoint.providerType)}`}
            >
              {endpoint.providerType}
            </span>
            <span className="font-mono text-xs font-bold text-[#0F0F0F]">
              {endpoint.slug}
            </span>
            <span
              className={`border-2 border-[#0F0F0F] px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                isActive
                  ? 'bg-[#2EE59D] text-[#0F0F0F]'
                  : 'bg-[#EAE4D3] text-[#0F0F0F]/70'
              }`}
            >
              {isActive ? 'ACTIVE' : 'PAUSED'}
            </span>
          </div>
          <div className="mt-1 text-xs font-medium text-[#0F0F0F]/75">{endpoint.name}</div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 border border-[#0F0F0F] bg-[#EAE4D3] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F0F0F]">
            <KeyRound className="h-3 w-3" />
            <span>{endpoint.signingSecretMasked}</span>
          </div>
          <button
            type="button"
            disabled={isRotating || saving}
            onClick={() => void handleRotateClick()}
            className={
              isRotating || saving
                ? 'brutal-btn-locked inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[11px] font-semibold'
                : 'brutal-btn-sm inline-flex items-center gap-1 bg-[#FFD43B] px-2 py-0.5 text-[11px] text-[#0F0F0F] hover:bg-[#FFE066]'
            }
          >
            <RefreshCw className={`h-3 w-3 ${isRotating ? 'animate-spin' : ''}`} />
            <span>{isRotating ? 'Rotating...' : 'Rotate Secret'}</span>
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
        <div className="sm:col-span-6">
          <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
            Target URL
          </label>
          <input
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            className="brutal-input h-8 w-full px-2.5 font-mono text-xs"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
            Max Retries
          </label>
          <input
            type="number"
            min={0}
            max={20}
            value={maxRetries}
            onChange={(e) => setMaxRetries(e.target.value)}
            className="brutal-input h-8 w-full px-2.5 font-mono text-xs tabular-nums"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
            Timeout (ms)
          </label>
          <input
            type="number"
            min={500}
            max={25000}
            step={100}
            value={timeoutMs}
            onChange={(e) => setTimeoutMs(e.target.value)}
            className="brutal-input h-8 w-full px-2.5 font-mono text-xs tabular-nums"
          />
        </div>

        <div className="flex items-end justify-between gap-2 sm:col-span-2">
          <label className="flex cursor-pointer items-center gap-1.5 font-mono text-xs font-bold text-[#0F0F0F]">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 border-2 border-[#0F0F0F] accent-[#0F0F0F]"
            />
            <span>Active</span>
          </label>
        </div>
      </div>

      {rowError && (
        <div className="mt-2 border-2 border-[#0F0F0F] bg-[#FF6B6B] px-2.5 py-1.5 font-mono text-[11px] font-bold text-[#0F0F0F]">
          {rowError}
        </div>
      )}

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={!isDirty || saving}
          onClick={() => void handleSave()}
          className={
            savedFlash
              ? 'border-2 border-[#0F0F0F] bg-[#2EE59D] px-2.5 py-1 font-mono text-[11px] font-bold text-[#0F0F0F]'
              : !isDirty || saving
                ? 'brutal-btn-locked inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-[11px] font-semibold'
                : 'brutal-btn-sm inline-flex items-center gap-1.5 bg-[#2EE59D] px-2.5 py-1 text-[11px] text-[#0F0F0F] hover:bg-[#52F2B2]'
          }
        >
          {savedFlash ? (
            <>
              <Check className="h-3 w-3" />
              <span>SAVED</span>
            </>
          ) : (
            <>
              <Save className="h-3 w-3" />
              <span>{saving ? 'SAVING...' : 'Save Changes'}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

export function PipelinesDrawer({
  isOpen,
  endpoints,
  onClose,
  onCreateEndpoint,
  onUpdateEndpoint,
}: PipelinesDrawerProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [providerType, setProviderType] = useState<ProviderType>('generic');
  const [targetUrl, setTargetUrl] = useState('http://api:5000/api/v1/simulator/receiver');
  const [signingSecret, setSigningSecret] = useState('');
  const [maxRetries, setMaxRetries] = useState('5');
  const [timeoutMs, setTimeoutMs] = useState('5000');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [rotatingIds, setRotatingIds] = useState<Set<number>>(() => new Set());
  const [revealedSecret, setRevealedSecret] = useState<RevealedSecretState | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const isOpenRef = useRef<boolean>(isOpen);
  useEffect(() => {
    isOpenRef.current = isOpen;
    if (!isOpen) {
      setRevealedSecret(null);
      setCopiedSecret(false);
      setCreateError(null);
      setSigningSecret('');
    }
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const handleClose = () => {
    isOpenRef.current = false;
    setRevealedSecret(null);
    setCopiedSecret(false);
    setCreateError(null);
    setSigningSecret('');
    onClose();
  };

  const trimmedCustomSecret = signingSecret.trim();
  const isCustomSecretTooShort =
    trimmedCustomSecret.length > 0 && trimmedCustomSecret.length < 8;

  const handleCopyRevealedSecret = async () => {
    if (!revealedSecret) return;
    const ok = await copyTextWithFallback(revealedSecret.secret);
    if (ok) {
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    }
  };

  const handleRotateSecret = async (endpoint: EndpointDto) => {
    setRotatingIds((prev) => {
      const next = new Set(prev);
      next.add(endpoint.id);
      return next;
    });
    try {
      const updated = await onUpdateEndpoint(endpoint.id, { rotateSecret: true });
      if (
        isOpenRef.current &&
        typeof updated.signingSecretRevealed === 'string' &&
        updated.signingSecretRevealed.length > 0
      ) {
        setCopiedSecret(false);
        setRevealedSecret({
          slug: updated.slug,
          secret: updated.signingSecretRevealed,
          source: 'rotated',
        });
      }
    } finally {
      setRotatingIds((prev) => {
        const next = new Set(prev);
        next.delete(endpoint.id);
        return next;
      });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (isCustomSecretTooShort) {
      setCreateError('Signing secret must be at least 8 characters when provided.');
      return;
    }

    setCreating(true);
    try {
      const created = await onCreateEndpoint({
        slug: slug.trim().toLowerCase(),
        name: name.trim(),
        providerType,
        targetUrl: targetUrl.trim(),
        ...(trimmedCustomSecret.length > 0 ? { signingSecret: trimmedCustomSecret } : {}),
        maxRetries: Number(maxRetries),
        timeoutMs: Number(timeoutMs),
        isActive: true,
      });
      if (
        isOpenRef.current &&
        typeof created.signingSecretRevealed === 'string' &&
        created.signingSecretRevealed.length > 0
      ) {
        setCopiedSecret(false);
        setRevealedSecret({
          slug: created.slug,
          secret: created.signingSecretRevealed,
          source: 'created',
        });
      }
      setSlug('');
      setName('');
      setSigningSecret('');
      setShowCreateForm(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create pipeline');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Webhook Pipelines Manager"
      onClick={handleClose}
      className="fixed inset-0 z-50 flex justify-end bg-[#0F0F0F]/55"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-2xl flex-col border-l-[3px] border-[#0F0F0F] bg-[#F4F0E6] shadow-brutal-lg"
      >
        <div className="flex items-center justify-between border-b-[3px] border-[#0F0F0F] bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-[#0F0F0F]" />
            <h2 className="font-display text-base font-black uppercase tracking-tight text-[#0F0F0F]">
              Pipelines &amp; Endpoints ({endpoints.length})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm((prev) => !prev)}
              className="brutal-btn-sm inline-flex items-center gap-1 bg-[#FFD43B] px-2.5 py-1 text-xs text-[#0F0F0F] hover:bg-[#FFE066]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showCreateForm ? 'Close Form' : 'New Pipeline'}</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close pipelines drawer"
              className="brutal-btn-sm bg-white p-1.5 text-[#0F0F0F] hover:bg-[#FF6B6B]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-5">
          {revealedSecret && (
            <div
              role="region"
              aria-label="One-time signing secret reveal"
              className="border-[3px] border-[#0F0F0F] bg-[#FFD43B] p-3.5 text-[#0F0F0F] shadow-brutal"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-[#0F0F0F]" />
                  <span className="font-display text-xs font-black uppercase text-[#0F0F0F]">
                    Copy Signing Secret Now (Shown Once)
                  </span>
                  <span className="border-2 border-[#0F0F0F] bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#0F0F0F]">
                    {revealedSecret.slug} · {revealedSecret.source}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRevealedSecret(null);
                    setCopiedSecret(false);
                  }}
                  aria-label="Dismiss revealed signing secret"
                  className="brutal-btn-sm bg-white px-2 py-0.5 text-[11px] text-[#0F0F0F] hover:bg-[#EAE4D3]"
                >
                  Dismiss
                </button>
              </div>
              <p className="mt-1.5 text-xs font-semibold text-[#0F0F0F]">
                Store this HMAC-SHA256 secret securely. Subsequent API fetches mask all but the last 4 characters.
              </p>
              <div className="mt-2.5 flex items-center justify-between gap-2 border-2 border-[#0F0F0F] bg-[#121212] px-3 py-2">
                <code className="select-all break-all font-mono text-xs font-semibold text-[#2EE59D] tabular-nums">
                  {revealedSecret.secret}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyRevealedSecret()}
                  className="brutal-btn-sm inline-flex shrink-0 items-center gap-1 bg-[#2EE59D] px-2.5 py-1 text-xs text-[#0F0F0F] hover:bg-[#52F2B2]"
                >
                  {copiedSecret ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied ✓</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {showCreateForm && (
            <form
              onSubmit={(e) => void handleCreate(e)}
              className="brutal-panel space-y-3 bg-white p-4"
            >
              <div className="font-display text-xs font-black uppercase text-[#0F0F0F]">
                Create Webhook Pipeline
              </div>

              {createError && (
                <div className="border-2 border-[#0F0F0F] bg-[#FF6B6B] px-3 py-2 font-mono text-xs font-bold text-[#0F0F0F]">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
                    Slug (a-z, 0-9, -)
                  </label>
                  <input
                    required
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="billing-stripe-eu"
                    className="brutal-input h-8 w-full px-2.5 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
                    Display Name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Stripe EU Billing Events"
                    className="brutal-input h-8 w-full px-2.5 text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
                    Provider
                  </label>
                  <select
                    value={providerType}
                    onChange={(e) => setProviderType(e.target.value as ProviderType)}
                    className="brutal-input h-8 w-full px-2.5 font-mono text-xs"
                  >
                    {PROVIDER_TYPES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
                    Signing Secret (Optional)
                  </label>
                  <input
                    minLength={8}
                    maxLength={128}
                    value={signingSecret}
                    onChange={(e) => setSigningSecret(e.target.value)}
                    placeholder="Auto-generated if blank"
                    className={`brutal-input h-8 w-full px-2.5 font-mono text-xs ${
                      isCustomSecretTooShort ? 'bg-[#FFF3B0]' : ''
                    }`}
                  />
                  {isCustomSecretTooShort && (
                    <div className="mt-1 font-mono text-[10px] font-bold text-[#0F0F0F]">
                      Must be at least 8 characters (or leave blank to auto-generate).
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
                    Target URL
                  </label>
                  <input
                    required
                    type="url"
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    className="brutal-input h-8 w-full px-2.5 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
                    Max Retries (0–20)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(e.target.value)}
                    className="brutal-input h-8 w-full px-2.5 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] font-bold uppercase text-[#0F0F0F]/75">
                    Timeout (500–25000 ms)
                  </label>
                  <input
                    type="number"
                    min={500}
                    max={25000}
                    step={100}
                    value={timeoutMs}
                    onChange={(e) => setTimeoutMs(e.target.value)}
                    className="brutal-input h-8 w-full px-2.5 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="brutal-btn-sm bg-[#EAE4D3] px-3 py-1 text-xs text-[#0F0F0F]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || isCustomSecretTooShort}
                  className={
                    creating || isCustomSecretTooShort
                      ? 'brutal-btn-locked px-3 py-1 font-mono text-xs font-semibold'
                      : 'brutal-btn-sm bg-[#2EE59D] px-3 py-1 text-xs text-[#0F0F0F] hover:bg-[#52F2B2]'
                  }
                >
                  {creating ? 'Creating...' : 'Create Pipeline'}
                </button>
              </div>
            </form>
          )}

          {endpoints.map((ep) => (
            <EndpointRowEditor
              key={`${ep.id}-${ep.targetUrl}-${ep.maxRetries}-${ep.timeoutMs}-${String(ep.isActive)}`}
              endpoint={ep}
              isRotating={rotatingIds.has(ep.id)}
              onSave={onUpdateEndpoint}
              onRotateSecret={handleRotateSecret}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
