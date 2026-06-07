import { useEffect, useMemo, useState } from "react";
import api from "@/lib/api";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, CreditCard, CheckCircle2, ExternalLink } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";

type PaymentStatus = "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "CANCELLED";

type Payment = {
  id: number;
  status: PaymentStatus;
  amountCents: number;
  currency: string;
  method: string | null;
  externalRef: string | null;
  dueAt: string | null;
  paidAt: string | null;
  createdAt: string;
  contractId: number | null;
  orderId: number | null;
  contract: { id: number; quote: { client: { name: string } | null; lead: { name: string } | null } } | null;
  order: { id: number; client: { name: string } | null; gallery: { accessToken: string } | null } | null;
};

const statusLabel: Record<PaymentStatus, string> = {
  PENDING: "Pendente",
  PAID: "Pago",
  FAILED: "Falhou",
  REFUNDED: "Reembolsado",
  CANCELLED: "Cancelado",
};

const statusBadgeClass: Record<PaymentStatus, string> = {
  PENDING: "bg-amber-500/10 text-amber-300 border-amber-500/20",
  PAID: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20",
  FAILED: "bg-red-500/10 text-red-300 border-red-500/20",
  REFUNDED: "bg-blue-500/10 text-blue-300 border-blue-500/20",
  CANCELLED: "bg-white/5 text-white/40 border-white/10",
};

const formatMoney = (cents: number, currency: string) => {
  if (currency === "BRL") return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return `${currency} ${(cents / 100).toFixed(2)}`;
};

const PaymentsManager = () => {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<PaymentStatus | "ALL">("ALL");
  const [refreshKey, setRefreshKey] = useState(0);

  const queryParams = useMemo(() => {
    const params: any = {};
    if (status !== "ALL") params.status = status;
    if (q.trim()) params.q = q.trim();
    return params;
  }, [q, status]);

  useEffect(() => {
    const fetchPayments = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/payments", { params: queryParams });
        const list = (res.data.payments ?? []) as Payment[];
        setPayments(list);
      } catch (error) {
        console.error("Error fetching payments:", error);
        toast.error("Erro ao carregar pagamentos");
      } finally {
        setIsLoading(false);
      }
    };
    fetchPayments();
  }, [queryParams, refreshKey]);

  const markPaid = async (paymentId: number) => {
    const reason = window.prompt("Informe o motivo/justificativa para marcar este pagamento como pago:");
    if (!reason?.trim()) {
      toast.error("Informe um motivo para marcar o pagamento como pago.");
      return;
    }
    const previous = payments;
    setPayments((prev) => prev.map((p) => (p.id === paymentId ? { ...p, status: "PAID", paidAt: new Date().toISOString() } : p)));
    try {
      await api.post(`/payments/${paymentId}/mark-paid`, { reason: reason.trim() });
      toast.success("Pagamento marcado como pago");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      console.error("Error marking paid:", error);
      toast.error(error?.response?.data?.message || "Erro ao marcar pagamento como pago");
      setPayments(previous);
    }
  };

  const cancelPayment = async (paymentId: number) => {
    try {
      await api.post(`/payments/${paymentId}/cancel`);
      toast.success("Pagamento cancelado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao cancelar pagamento");
    }
  };

  const deletePayment = async (paymentId: number) => {
    try {
      await api.delete(`/payments/${paymentId}`, { data: { confirmation: "EXCLUIR" } });
      toast.success("Pagamento excluído");
      setPayments((prev) => prev.filter((payment) => payment.id !== paymentId));
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Não foi possível excluir pagamento");
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12 pb-32">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">CRM · Payments</h2>
          <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black">
            Cobranças, confirmação e desbloqueio automático
          </p>
        </div>

        <div className="flex flex-col md:flex-row gap-4 md:items-center">
          <div className="relative w-full md:w-80">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filtro rápido (opcional)"
              className="bg-white/5 border-white/5 h-12 rounded-2xl focus:border-white/20"
            />
          </div>

          <Select value={status} onValueChange={(v: any) => setStatus(v)}>
            <SelectTrigger className="w-full md:w-56 h-12 rounded-2xl bg-white/5 border-white/5 focus:border-white/20">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent className="bg-[#0c0c0c] border border-white/10 text-white rounded-2xl">
              <SelectItem value="ALL">Todos</SelectItem>
              <SelectItem value="PENDING">Pendente</SelectItem>
              <SelectItem value="PAID">Pago</SelectItem>
              <SelectItem value="FAILED">Falhou</SelectItem>
              <SelectItem value="REFUNDED">Reembolsado</SelectItem>
              <SelectItem value="CANCELLED">Cancelado</SelectItem>
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            onClick={() => setRefreshKey((k) => k + 1)}
            className="bg-white/5 border-white/5 hover:bg-white/10 text-white h-12 rounded-2xl font-bold"
          >
            Atualizar
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="animate-spin text-white/20" size={32} />
        </div>
      ) : (
        <div className="bg-[#080808]/50 backdrop-blur-xl border border-white/5 rounded-3xl overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-white/5">
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Pagamento</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Referência</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Status</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black text-right">Valor</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => {
                const refName =
                  p.contract?.quote?.client?.name ||
                  p.contract?.quote?.lead?.name ||
                  p.order?.client?.name ||
                  (p.contractId ? `Contrato #${p.contractId}` : p.orderId ? `Pedido #${p.orderId}` : "—");

                const portalLink = p.order?.gallery?.accessToken ? `/cliente/${p.order.gallery.accessToken}` : null;

                return (
                  <TableRow key={p.id} className="border-white/5">
                    <TableCell className="py-5">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/5 flex items-center justify-center text-white/30">
                          <CreditCard size={16} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">#{p.id}</p>
                          <p className="text-[10px] text-white/30 uppercase tracking-widest font-black">
                            {new Date(p.createdAt).toLocaleDateString("pt-BR")}
                            {p.paidAt ? ` · pago ${new Date(p.paidAt).toLocaleDateString("pt-BR")}` : ""}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-white/70 text-xs font-bold">{refName}</TableCell>
                    <TableCell>
                      <Badge className={`rounded-xl border ${statusBadgeClass[p.status]}`}>{statusLabel[p.status]}</Badge>
                    </TableCell>
                    <TableCell className="text-right text-white font-bold text-sm">{formatMoney(p.amountCents || 0, p.currency || "BRL")}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          onClick={() => markPaid(p.id)}
                          disabled={p.status === "PAID"}
                          variant="outline"
                          className="h-9 rounded-xl bg-white/5 border-white/5 hover:bg-white/10 text-white text-xs font-bold disabled:opacity-40"
                        >
                          <CheckCircle2 size={14} className="mr-2" />
                          Marcar pago
                        </Button>
                        {portalLink ? (
                          <Button
                            asChild
                            variant="outline"
                            className="h-9 rounded-xl bg-white/5 border-white/5 hover:bg-white/10 text-white text-xs font-bold"
                          >
                            <a href={portalLink} target="_blank" rel="noreferrer">
                              <ExternalLink size={14} className="mr-2" />
                              Portal
                            </a>
                          </Button>
                        ) : null}
                        <div className="w-44">
                          <AdminRecordActions
                            actions={[
                              {
                                label: "Cancelar",
                                title: "Cancelar pagamento?",
                                description: "Pagamentos pendentes serão mantidos no histórico como cancelados. Pagamentos PAID são bloqueados.",
                                disabled: p.status === "PAID",
                                disabledReason: "Pagamento PAID deve permanecer no histórico financeiro.",
                                onConfirm: () => cancelPayment(p.id),
                              },
                              {
                                label: "Excluir",
                                title: "Excluir pagamento permanentemente?",
                                description: "Só é permitido para pagamento não pago, sem referência externa e com confirmação forte.",
                                confirmText: "EXCLUIR",
                                tone: "danger",
                                disabled: p.status === "PAID" || Boolean(p.externalRef),
                                disabledReason: "Pagamentos pagos ou com referência externa não podem ser excluídos.",
                                onConfirm: () => deletePayment(p.id),
                              },
                            ]}
                          />
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {payments.length === 0 ? (
                <TableRow className="border-white/5">
                  <TableCell colSpan={5} className="py-16 text-center text-white/30 text-sm italic">
                    Nenhum pagamento encontrado.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      )}
    </motion.div>
  );
};

export default PaymentsManager;
