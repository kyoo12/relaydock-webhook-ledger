import { useState } from 'react';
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
    <div className="rounded border border-zinc-800 bg-zinc-950/70 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${getProviderBadgeClass(endpoint.providerType)}`}
            >
              {endpoint.providerType}
            </span>
            <span className="font-mono text-xs font-semibold text-zinc-100">
              {endpoint.slug}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                isActive
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-zinc-700 bg-zinc-900 text-zinc-500'
              }`}
            >
              {isActive ? 'ACTIVE' : 'PAUSED'}
            </span>
          </div>
          <div className="mt-1 text-xs text-zinc-400">{endpoint.name}</div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-400">
            <KeyRound className="h-3 w-3 text-zinc-500" />
            <span>{endpoint.signingSecretMasked}</span>
          </div>
          <button
            type="button"
            disabled={isRotating || saving}
            onClick={() => void handleRotateClick()}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
              isRotating || saving
                ? 'cursor-not-allowed border-zinc-800 bg-zinc-900 text-zinc-600'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
            }`}
          >
            <RefreshCw className={`h-3 w-3 ${isRotating ? 'animate-spin' : ''}`} />
            <span>{isRotating ? 'Rotating...' : 'Rotate Secret'}</span>
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
        <div className="sm:col-span-6">
          <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
            Target URL
          </label>
          <input
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-200 focus:border-emerald-500/50 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
            Max Retries
          </label>
          <input
            type="number"
            min={0}
            max={20}
            value={maxRetries}
            onChange={(e) => setMaxRetries(e.target.value)}
            className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-200 tabular-nums focus:border-emerald-500/50 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
            Timeout (ms)
          </label>
          <input
            type="number"
            min={500}
            max={25000}
            step={100}
            value={timeoutMs}
            onChange={(e) => setTimeoutMs(e.target.value)}
            className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-200 tabular-nums focus:border-emerald-500/50 focus:outline-none"
          />
        </div>

        <div className="flex items-end justify-between gap-2 sm:col-span-2">
          <label className="flex cursor-pointer items-center gap-1.5 font-mono text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
            />
            <span>Active</span>
          </label>
        </div>
      </div>

      {rowError && (
        <div className="mt-2 rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 font-mono text-[11px] text-rose-300">
          {rowError}
        </div>
      )}

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={!isDirty || saving}
          onClick={() => void handleSave()}
          className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
            savedFlash
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : !isDirty || saving
                ? 'cursor-not-allowed border-zinc-800 bg-zinc-900 text-zinc-600'
                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
          }`}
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

  if (!isOpen) {
    return null;
  }

  const handleClose = () => {
    setRevealedSecret(null);
    setCopiedSecret(false);
    setCreateError(null);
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
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-2xl flex-col border-l border-zinc-800 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Pipelines &amp; Endpoints ({endpoints.length})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-mono text-xs text-emerald-200 hover:bg-emerald-500/25"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showCreateForm ? 'Close Form' : 'New Pipeline'}</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close pipelines drawer"
              className="rounded border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {revealedSecret && (
            <div
              role="region"
              aria-label="One-time signing secret reveal"
              className="rounded border border-amber-500/50 bg-amber-950/30 p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
                  <span className="font-mono text-xs font-semibold text-amber-200">
                    Copy Signing Secret Now (Shown Once)
                  </span>
                  <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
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
                  className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-400 hover:text-zinc-200"
                >
                  Dismiss
                </button>
              </div>
              <p className="mt-1.5 text-xs text-amber-200/80">
                Store this HMAC-SHA256 secret securely. Subsequent API fetches mask all but the last 4 characters.
              </p>
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-950 px-3 py-2">
                <code className="select-all break-all font-mono text-xs text-emerald-300 tabular-nums">
                  {revealedSecret.secret}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyRevealedSecret()}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-mono text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
                >
                  {copiedSecret ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-300" />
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
              className="space-y-3 rounded border border-emerald-500/30 bg-zinc-950 p-4"
            >
              <div className="font-mono text-xs font-semibold text-emerald-300">
                Create Webhook Pipeline
              </div>

              {createError && (
                <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-300">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
                    Slug (a-z, 0-9, -)
                  </label>
                  <input
                    required
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="billing-stripe-eu"
                    className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
                    Display Name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Stripe EU Billing Events"
                    className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
                    Provider
                  </label>
                  <select
                    value={providerType}
                    onChange={(e) => setProviderType(e.target.value as ProviderType)}
                    className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
                  >
                    {PROVIDER_TYPES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
                    Signing Secret (Optional)
                  </label>
                  <input
                    minLength={8}
                    maxLength={128}
                    value={signingSecret}
                    onChange={(e) => setSigningSecret(e.target.value)}
                    placeholder="Auto-generated if blank"
                    className={`h-8 w-full rounded border bg-zinc-900 px-2.5 font-mono text-xs text-zinc-100 focus:outline-none ${
                      isCustomSecretTooShort
                        ? 'border-rose-500/60 focus:border-rose-400'
                        : 'border-zinc-800 focus:border-emerald-500/50'
                    }`}
                  />
                  {isCustomSecretTooShort && (
                    <div className="mt-1 font-mono text-[10px] text-rose-400">
                      Must be at least 8 characters (or leave blank to auto-generate).
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
                    Target URL
                  </label>
                  <input
                    required
                    type="url"
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
                    Max Retries (0–20)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(e.target.value)}
                    className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-500">
                    Timeout (500–25000 ms)
                  </label>
                  <input
                    type="number"
                    min={500}
                    max={25000}
                    step={100}
                    value={timeoutMs}
                    onChange={(e) => setTimeoutMs(e.target.value)}
                    className="h-8 w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="rounded border border-zinc-800 bg-zinc-900 px-3 py-1 font-mono text-xs text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || isCustomSecretTooShort}
                  className={`rounded border px-3 py-1 font-mono text-xs font-medium ${
                    creating || isCustomSecretTooShort
                      ? 'cursor-not-allowed border-zinc-800 bg-zinc-900 text-zinc-600'
                      : 'border-emerald-500/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                  }`}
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
