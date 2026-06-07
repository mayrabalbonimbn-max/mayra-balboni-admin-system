import { CheckCircle2, FileText, ScrollText, CreditCard, CalendarDays, Image, UserPlus, Zap } from "lucide-react";

interface ActivityEvent {
  id: number;
  type: string;
  data?: any;
  createdAt: string;
}

const EVENT_CONFIG: Record<
  string,
  { label: string; icon: React.ReactNode; color: string; dot: string }
> = {
  LEAD_CREATED: {
    label: "Lead criado",
    icon: <UserPlus size={14} />,
    color: "text-blue-400",
    dot: "bg-blue-400",
  },
  QUOTE_CREATED: {
    label: "Orçamento criado",
    icon: <FileText size={14} />,
    color: "text-amber-400",
    dot: "bg-amber-400",
  },
  QUOTE_CREATED_FROM_LEAD: {
    label: "Orçamento gerado do lead",
    icon: <FileText size={14} />,
    color: "text-amber-400",
    dot: "bg-amber-400",
  },
  QUOTE_UPDATED_ITEMS: {
    label: "Orçamento atualizado",
    icon: <FileText size={14} />,
    color: "text-amber-300",
    dot: "bg-amber-300",
  },
  QUOTE_DUPLICATED: {
    label: "Orçamento duplicado",
    icon: <FileText size={14} />,
    color: "text-amber-300",
    dot: "bg-amber-300",
  },
  CONTRACT_CREATED: {
    label: "Contrato criado",
    icon: <ScrollText size={14} />,
    color: "text-purple-400",
    dot: "bg-purple-400",
  },
  CONTRACT_SIGNED: {
    label: "Contrato assinado",
    icon: <CheckCircle2 size={14} />,
    color: "text-emerald-400",
    dot: "bg-emerald-400",
  },
  CONTRACT_DUPLICATED: {
    label: "Contrato duplicado",
    icon: <ScrollText size={14} />,
    color: "text-purple-300",
    dot: "bg-purple-300",
  },
  PAYMENT_CONFIRMED: {
    label: "Pagamento confirmado",
    icon: <CreditCard size={14} />,
    color: "text-emerald-400",
    dot: "bg-emerald-400",
  },
  APPOINTMENT_CREATED: {
    label: "Agendamento criado",
    icon: <CalendarDays size={14} />,
    color: "text-sky-400",
    dot: "bg-sky-400",
  },
  GALLERY_CREATED: {
    label: "Galeria criada",
    icon: <Image size={14} />,
    color: "text-pink-400",
    dot: "bg-pink-400",
  },
};

const DEFAULT_CONFIG = {
  label: (type: string) =>
    type
      .toLowerCase()
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase()),
  icon: <Zap size={14} />,
  color: "text-white/40",
  dot: "bg-white/20",
};

interface ClientTimelineProps {
  events: ActivityEvent[];
}

export const ClientTimeline = ({ events }: ClientTimelineProps) => {
  if (!events || events.length === 0) {
    return (
      <div className="py-10 text-center text-white/20 text-sm italic">
        Nenhum evento registrado ainda.
      </div>
    );
  }

  const sorted = [...events].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  return (
    <div className="relative space-y-0">
      {/* Vertical line */}
      <div className="absolute left-[17px] top-2 bottom-2 w-px bg-white/5" />

      {sorted.map((event, idx) => {
        const cfg = EVENT_CONFIG[event.type];
        const label = cfg ? cfg.label : DEFAULT_CONFIG.label(event.type);
        const icon = cfg ? cfg.icon : DEFAULT_CONFIG.icon;
        const color = cfg ? cfg.color : DEFAULT_CONFIG.color;
        const dot = cfg ? cfg.dot : DEFAULT_CONFIG.dot;
        const isLast = idx === sorted.length - 1;

        return (
          <div key={event.id} className={`relative flex gap-4 ${isLast ? "" : "pb-5"}`}>
            {/* Dot */}
            <div className="relative z-10 flex-shrink-0 w-[35px] flex items-start pt-0.5 justify-center">
              <div
                className={`w-6 h-6 rounded-full ${dot} bg-opacity-20 border border-white/10 flex items-center justify-center ${color}`}
              >
                {icon}
              </div>
            </div>

            {/* Content */}
            <div className="flex-1 pt-0.5 pb-0">
              <div className="flex items-start justify-between gap-2">
                <p className={`text-xs font-bold ${color}`}>{label}</p>
                <p className="text-[10px] text-white/20 uppercase tracking-widest font-black whitespace-nowrap">
                  {new Date(event.createdAt).toLocaleDateString("pt-BR", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </div>
              {event.data && Object.keys(event.data).length > 0 && (
                <p className="text-[10px] text-white/30 mt-0.5">
                  {Object.entries(event.data)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(" · ")}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default ClientTimeline;
