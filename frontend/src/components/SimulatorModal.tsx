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
  badgeBgClass: string;
  icon: React.ReactNode;
}

const SCENARIO_CARDS: ScenarioCard[] = [
  {
    mode: 'healthy_200',
    title: 'Healthy 200',
    subtitle: '30–65ms downstream ACK on attempt #1',
    badge: '200 OK',
    badgeBgClass: 'bg-[#2EE59D]',
    icon: <CheckCircle2 className="h-4 w-4 text-[#0F0F0F]" />,
  },
  {
    mode: 'flaky_recover_on_3',
    title: 'Flaky 503 -> Recover on #3',
    subtitle: 'Fails attempts #1–#2 with 503, recovers on #3 via Celery backoff',
    badge: '503 -> 200',
    badgeBgClass: 'bg-[#FFD43B]',
    icon: <RotateCw className="h-4 w-4 text-[#0F0F0F]" />,
  },
  {
    mode: 'permanent_500_dlq',
    title: 'Permanent 500 -> Dead-Letter',
    subtitle: 'Exhausts maxRetries and moves to DEAD_LETTER queue',
    badge: '500 -> DLQ',
    badgeBgClass: 'bg-[#FF6B6B]',
    icon: <AlertTriangle className="h-4 w-4 text-[#0F0F0F]" />,
  },
  {
    mode: 'slow_timeout',
    title: 'Slow Timeout',
    subtitle: 'Simulates 6.2s upstream stall triggering client timeout',
    badge: '6.2s STALL',
    badgeBgClass: 'bg-[#38BDF8]',
    icon: <Hourglass className="h-4 w-4 text-[#0F0F0F]" />,
  },
  {
    mode: 'invalid_signature',
    title: 'Invalid HMAC 401',
    subtitle: 'Tampers X-RelayDock-Signature so ingress rejects before queue',
    badge: '401 REJECT',
    badgeBgClass: 'bg-[#C4B5FD]',
    icon: <ShieldAlert className="h-4 w-4 text-[#0F0F0F]" />,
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
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F0F0F]/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden border-[3px] border-[#0F0F0F] bg-[#F4F0E6] shadow-brutal-lg"
      >
        <div className="flex items-center justify-between border-b-[3px] border-[#0F0F0F] bg-white px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center border-2 border-[#0F0F0F] bg-[#FFD43B]">
              <Flame className="h-4 w-4 text-[#0F0F0F]" />
            </div>
            <h2 className="font-display text-base font-black uppercase tracking-tight text-[#0F0F0F]">
              Webhook Chaos Simulator
            </h2>
            <span className="border-2 border-[#0F0F0F] bg-[#EAE4D3] px-2 py-0.5 font-mono text-[10px] font-bold text-[#0F0F0F]">
              POST /api/v1/simulator/emit
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close simulator"
            className="brutal-btn-sm bg-white p-1 text-[#0F0F0F] hover:bg-[#FF6B6B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 space-y-4 overflow-y-auto p-5"
        >
          {error && (
            <div className="border-2 border-[#0F0F0F] bg-[#FF6B6B] px-3 py-2 font-mono text-xs font-bold text-[#0F0F0F] shadow-brutal-xs">
              {error}
            </div>
          )}

          <div>
            <div className="mb-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
              01 // Select Chaos Scenario
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {SCENARIO_CARDS.map((card) => {
                const selected = behaviorMode === card.mode;
                return (
                  <button
                    key={card.mode}
                    type="button"
                    onClick={() => setBehaviorMode(card.mode)}
                    className={`flex flex-col items-start p-3 text-left transition-all duration-75 ${
                      selected
                        ? 'border-2 border-[#0F0F0F] bg-[#FFD43B] text-[#0F0F0F] shadow-none translate-x-[2px] translate-y-[2px]'
                        : 'brutal-card bg-white text-[#0F0F0F] hover:bg-[#FAF7EE]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      {card.icon}
                      <span
                        className={`border border-[#0F0F0F] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0F0F0F] ${card.badgeBgClass}`}
                      >
                        {card.badge}
                      </span>
                    </div>
                    <div className="mt-2 font-display text-xs font-extrabold text-[#0F0F0F]">
                      {card.title}
                    </div>
                    <div className="mt-1 text-[11px] font-medium leading-snug text-[#0F0F0F]/80">
                      {card.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                02 // Target Pipeline
              </label>
              <select
                value={selectedSlug}
                onChange={(e) => handleEndpointChange(e.target.value)}
                className="brutal-input h-9 w-full px-3 font-mono text-xs font-medium"
              >
                {selectableEndpoints.map((ep) => (
                  <option key={ep.id} value={ep.slug}>
                    {ep.slug} — {ep.name} {!ep.isActive ? '(INACTIVE)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                03 // Event Type
              </label>
              <input
                type="text"
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                placeholder="payment.settled"
                className="brutal-input h-9 w-full px-3 font-mono text-xs font-medium"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                04 // Signed Payload Preview (JSON)
              </label>
              {!jsonCheck.ok && (
                <span className="border border-[#0F0F0F] bg-[#FF6B6B] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#0F0F0F]">
                  {jsonCheck.error}
                </span>
              )}
            </div>
            <textarea
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              spellCheck={false}
              rows={8}
              className={`w-full border-2 bg-[#121212] p-3 font-mono text-xs text-[#F4F0E6] shadow-brutal-xs focus:outline-none ${
                jsonCheck.ok
                  ? 'border-[#0F0F0F] focus:ring-2 focus:ring-[#FFD43B]'
                  : 'border-[#FF6B6B]'
              }`}
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t-2 border-[#0F0F0F] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="brutal-btn-sm bg-white px-3.5 py-1.5 text-xs text-[#0F0F0F] hover:bg-[#EAE4D3]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !selectedSlug || !jsonCheck.ok}
              className={
                isSubmitting || !selectedSlug || !jsonCheck.ok
                  ? 'brutal-btn-locked inline-flex items-center gap-1.5 px-4 py-1.5 font-mono text-xs font-semibold'
                  : 'brutal-btn inline-flex items-center gap-1.5 bg-[#2EE59D] px-4 py-1.5 font-display text-xs font-extrabold uppercase text-[#0F0F0F] hover:bg-[#52F2B2]'
              }
            >
              <Zap className="h-3.5 w-3.5" />
              <span>{isSubmitting ? 'EMITTING...' : 'Emit Signed Webhook'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
