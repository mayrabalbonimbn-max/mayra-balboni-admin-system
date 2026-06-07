import { useState, type ReactNode } from "react";
import { Archive, RotateCcw, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export type AdminRecordAction = {
  label: string;
  title: string;
  description: string;
  confirmText?: string;
  icon?: ReactNode;
  disabled?: boolean;
  disabledReason?: string;
  tone?: "default" | "danger";
  onConfirm: () => Promise<void> | void;
};

const iconFor = (label: string) => {
  const normalized = label.toLowerCase();
  if (normalized.includes("restaur")) return <RotateCcw size={14} />;
  if (normalized.includes("exclu")) return <Trash2 size={14} />;
  if (normalized.includes("cancel")) return <XCircle size={14} />;
  return <Archive size={14} />;
};

export const AdminRecordActions = ({ actions }: { actions: AdminRecordAction[] }) => (
  <div className="grid gap-2">
    {actions.map((action) => (
      <ConfirmAction key={action.label} action={action} />
    ))}
  </div>
);

const ConfirmAction = ({ action }: { action: AdminRecordAction }) => {
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const needsText = Boolean(action.confirmText);
  const confirmed = !needsText || typed === action.confirmText;
  const disabled = action.disabled || busy;

  const run = async () => {
    if (!confirmed || disabled) return;
    setBusy(true);
    try {
      await action.onConfirm();
      setOpen(false);
      setTyped("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          disabled={disabled}
          variant="outline"
          className={`h-10 w-full rounded-2xl border text-[10px] font-black uppercase tracking-[0.14em] disabled:opacity-40 ${
            action.tone === "danger"
              ? "border-red-400/20 bg-red-400/10 text-red-100 hover:bg-red-400/15"
              : "border-white/10 bg-white/5 text-white hover:bg-white/10"
          }`}
          title={action.disabled ? action.disabledReason : undefined}
        >
          <span className="mr-2">{action.icon ?? iconFor(action.label)}</span>
          {action.label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-w-md rounded-3xl border border-white/10 bg-[#0c0c0c] text-white">
        <AlertDialogHeader>
          <AlertDialogTitle>{action.title}</AlertDialogTitle>
          <AlertDialogDescription className="text-white/45">{action.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {action.disabled && action.disabledReason ? (
          <div className="rounded-2xl border border-amber-300/15 bg-amber-300/10 p-3 text-sm leading-6 text-amber-100/75">
            {action.disabledReason}
          </div>
        ) : null}
        {needsText ? (
          <div className="space-y-2">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/35">
              Digite {action.confirmText}
            </p>
            <Input value={typed} onChange={(event) => setTyped(event.target.value)} className="h-11 rounded-2xl border-white/10 bg-white/5" />
          </div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-2xl border-white/10 bg-transparent text-white/60 hover:bg-white/5">Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={!confirmed || disabled}
            onClick={(event) => {
              event.preventDefault();
              void run();
            }}
            className={action.tone === "danger" ? "rounded-2xl bg-red-600 text-white hover:bg-red-700" : "rounded-2xl bg-white text-black hover:bg-white/90"}
          >
            Confirmar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
