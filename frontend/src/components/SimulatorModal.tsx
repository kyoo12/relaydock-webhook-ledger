import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  Hourglass,
  RotateCw,
  ShieldAlert,
  X,
  Zap,
} from 'lucide-react';
import type {
  EndpointDto,
  SimulatorBehaviorMode,
  SimulatorEmitRequestDto,
} from '../types';
import { parseJsonObject, prettyJson } from '../utils/format';

interface SimulatorModalProps {
  isOpen: boolean;
  endpoints: EndpointDto[];
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onEmit: (payload: SimulatorEmitRequestDto) => Promise<void>;
}

interface ScenarioCard {
  mode: SimulatorBehaviorMode;
  title: string;
  subtitle: string;
  badge: string;
  accentClass: string;
  icon: React.ReactNode;
}

const SCENARIO_CARDS: ScenarioCard[] = [
  {
    mode: 'healthy_200',
    title: 'Healthy 200',
    subtitle: '30–65ms downstream ACK on attempt #1',
    badge: '200 OK',
    accentClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    icon: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
  },
  {
    mode: 'flaky_recover_on_3',
    title: 'Flaky 503 -> Recover on #3',
    subtitle: 'Fails attempts #1–#2 with 503, recovers on #3 via Celery backoff',
    badge: '503 -> 200',
    accentClass: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    icon: <RotateCw className="h-4 w-4 text-amber-400" />,
  },
  {
    mode: 'permanent_500_dlq',
    title: 'Permanent 500 -> Dead-Letter',
    subtitle: 'Exhausts maxRetries and moves to DEAD_LETTER queue',
    badge: '500 -> DLQ',
    accentClass: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
    icon: <AlertTriangle className="h-4 w-4 text-rose-400" />,
  },
  {
    mode: 'slow_timeout',
    title: 'Slow Timeout',
    subtitle: 'Simulates 6.2s upstream stall triggering client timeout',
    badge: '6.2s STALL',
    accentClass: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
    icon: <Hourglass className="h-4 w-4 text-sky-400" />,
  },
  {
    mode: 'invalid_signature',
    title: 'Invalid HMAC 401',
    subtitle: 'Tampers X-RelayDock-Signature so ingress rejects before queue',
    badge: '401 REJECT',
    accentClass: 'border-rose-500/40 bg-rose-950/50 text-rose-300',
    icon: <ShieldAlert className="h-4 w-4 text-rose-400" />,
  },
];

function defaultEventTypeForProvider(providerType: string): string {
  switch (providerType) {
    case 'mollie':
      return 'payment.settled';
    case 'hubspot':
      return 'contact.lifecycle_updated';
    case 'exact':
      return 'invoice.ledger_posted';
    case 'stripe':
      return 'charge.succeeded';
    default:
      return 'webhook.dispatched';
  }
}

function buildSamplePayload(providerType: string, eventType: string): Record<string, unknown> {
  switch (providerType) {
    case 'mollie':
      return {
        eventType,
        paymentId: 'tr_EU9482710',
        amount: { currency: 'EUR', value: '249.00' },
        settlementId: 'stl_amsterdam_2026_12',
        region: 'eu-central-1',
      };
    case 'hubspot':
      return {
        eventType,
        portalId: 4829104,
        contactId: 'cnt_eu_99124',
        lifecycleStage: 'customer',
        emailDomain: 'acme-nordics.eu',
      };
    case 'exact':
      return {
        eventType,
        division: 104200,
        invoiceNumber: 'INV-2026-0841',
        netAmountEur: 1420.5,
        vatCode: 'NL-21',
      };
    default:
      return {
        eventType,
        source: 'relaydock-chaos-simulator',
        environment: 'production',
        correlationId: 'corr_88412a',
      };
  }
}

export function SimulatorModal({
  isOpen,
  endpoints,
  isSubmitting,
  error,
  onClose,
  onEmit,
}: SimulatorModalProps) {
  const activeEndpoints = useMemo(
    () => endpoints.filter((ep) => ep.isActive),
    [endpoints],
  );
  const selectableEndpoints = activeEndpoints.length > 0 ? activeEndpoints : endpoints;

  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [behaviorMode, setBehaviorMode] = useState<SimulatorBehaviorMode>('healthy_200');
  const [eventType, setEventType] = useState<string>('payment.settled');
  const [payloadText, setPayloadText] = useState<string>(() =>
    prettyJson(buildSamplePayload('mollie', 'payment.settled')),
  );

  useEffect(() => {
    if (!isOpen) return;
    if (selectableEndpoints.length > 0) {
      const currentExists = selectableEndpoints.some((ep) => ep.slug === selectedSlug);
      if (!currentExists) {
        const first = selectableEndpoints[0];
        if (first) {
          setSelectedSlug(first.slug);
          const nextEventType = defaultEventTypeForProvider(first.providerType);
          setEventType(nextEventType);
          setPayloadText(prettyJson(buildSamplePayload(first.providerType, nextEventType)));
        }
      }
    }
  }, [isOpen, selectableEndpoints, selectedSlug]);

  const jsonCheck = useMemo(() => parseJsonObject(payloadText), [payloadText]);

  if (!isOpen) {
    return null;
  }

  const handleEndpointChange = (slug: string) => {
    setSelectedSlug(slug);
    const found = endpoints.find((ep) => ep.slug === slug);
    const provider = found?.providerType ?? 'generic';
    const nextType = defaultEventTypeForProvider(provider);
    setEventType(nextType);
    setPayloadText(prettyJson(buildSamplePayload(provider, nextType)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlug || !jsonCheck.ok || !jsonCheck.value) {
      return;
    }
    await onEmit({
      endpointSlug: selectedSlug,
      eventType: eventType.trim() || 'webhook.received',
      behaviorMode,
      customPayload: jsonCheck.value,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Webhook Chaos Simulator"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded border border-zinc-800 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Flame className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              Webhook Chaos Simulator
            </h2>
            <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
              POST /api/v1/simulator/emit
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close simulator"
            className="rounded border border-zinc-800 bg-zinc-950 p-1 text-zinc-400 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-300">
              {error}
            </div>
          )}

          <div>
            <div className="mb-2 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              1. Select Chaos Scenario
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {SCENARIO_CARDS.map((card) => {
                const selected = behaviorMode === card.mode;
                return (
                  <button
                    key={card.mode}
                    type="button"
                    onClick={() => setBehaviorMode(card.mode)}
                    className={`flex flex-col items-start rounded border p-3 text-left transition-colors ${
                      selected
                        ? 'border-emerald-500/60 bg-zinc-800/90 ring-1 ring-emerald-500/30'
                        : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      {card.icon}
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${card.accentClass}`}
                      >
                        {card.badge}
                      </span>
                    </div>
                    <div className="mt-2 text-xs font-semibold text-zinc-100">
                      {card.title}
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-zinc-400">
                      {card.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                2. Target Pipeline
              </label>
              <select
                value={selectedSlug}
                onChange={(e) => handleEndpointChange(e.target.value)}
                className="h-9 w-full rounded border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
              >
                {selectableEndpoints.map((ep) => (
                  <option key={ep.id} value={ep.slug}>
                    {ep.slug} — {ep.name} {!ep.isActive ? '(INACTIVE)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                3. Event Type
              </label>
              <input
                type="text"
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                placeholder="payment.settled"
                className="h-9 w-full rounded border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                4. Signed Payload Preview (JSON)
              </label>
              {!jsonCheck.ok && (
                <span className="font-mono text-[11px] text-rose-400">
                  {jsonCheck.error}
                </span>
              )}
            </div>
            <textarea
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              spellCheck={false}
              rows={8}
              className={`w-full rounded border bg-zinc-950 p-3 font-mono text-xs text-zinc-200 focus:outline-none ${
                jsonCheck.ok
                  ? 'border-zinc-800 focus:border-emerald-500/50'
                  : 'border-rose-500/60'
              }`}
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-800 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-zinc-800 bg-zinc-950 px-3.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !selectedSlug || !jsonCheck.ok}
              className={`inline-flex items-center gap-1.5 rounded border px-4 py-1.5 font-mono text-xs font-medium transition-colors ${
                isSubmitting || !selectedSlug || !jsonCheck.ok
                  ? 'cursor-not-allowed border-zinc-800 bg-zinc-950 text-zinc-600'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              <Zap className="h-3.5 w-3.5 text-emerald-400" />
              <span>{isSubmitting ? 'EMITTING...' : 'Emit Signed Webhook'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
