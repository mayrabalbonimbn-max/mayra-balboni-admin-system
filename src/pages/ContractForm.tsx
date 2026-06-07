import { FormEvent, ReactElement, ReactNode, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Loader2, ShieldCheck, Send } from "lucide-react";
import LegalLinks from "@/components/LegalLinks";
import { formatCpf, formatPhone, formatRg } from "@/lib/masks";

const initialForm = {
  personalData: {
    fullName: "",
    cpf: "",
    rg: "",
    birthDate: "",
    civilStatus: "",
    profession: "",
    nationality: "Brasileira",
  },
  contactData: {
    phone: "",
    alternatePhone: "",
    email: "",
    instagram: "",
  },
  addressData: {
    zipCode: "",
    street: "",
    number: "",
    complement: "",
    neighborhood: "",
    city: "",
    state: "",
  },
  serviceConfirmation: {
    serviceType: "Ensaio",
    selectedPackageId: "",
    packageName: "",
    photosIncluded: "",
    originalValue: "",
    approvedValue: "",
    discountPercent: "",
    discountValue: "",
    paymentMethod: "",
    reservationValue: "",
    remainingValue: "",
    extraPhotos: "0",
    extraHours: "0",
    desiredDate: "",
    desiredPeriod: "",
    desiredTime: "",
    location: "",
    locationAddress: "",
    peopleCount: "",
    photographedNames: "",
    objective: "",
    observations: "",
  },
  paymentData: {
    method: "",
    originalValue: "",
    totalValue: "",
    discountPercent: "",
    discountValue: "",
    reservationValue: "",
    reservationDueDate: "",
    remainingValue: "",
    remainingDueDate: "",
    conditions: "",
  },
  imageUseConsent: {
    authorization: "",
    instagramTag: "",
    tagInstagram: "",
  },
  minorData: {
    hasMinors: "",
    minorName: "",
    minorBirthDate: "",
    minorRg: "",
    legalGuardianName: "",
    legalGuardianCpf: "",
    legalGuardianRg: "",
    legalGuardianPhone: "",
    legalGuardianEmail: "",
    relationship: "",
    minorImageAuthorization: "",
    guardianAttendanceAware: "",
  },
  witnessData: {
    fullName: "",
    cpf: "",
    email: "",
    phone: "",
  },
  budgetConsent: {
    packageAware: false,
    photosAware: false,
    reserveAware: false,
    dateConfirmationAware: false,
  },
  agendaDeliveryConsent: {
    temporaryReservationAware: false,
    dateReleaseAware: false,
    selectionGalleryAware: false,
    deliveryDeadlineAware: false,
    onlineDeliveryAware: false,
  },
  finalConsent: {
    truthfulData: false,
    contractUse: false,
    dataProcessing: false,
    contractGenerationAware: false,
    adminApprovalAware: false,
    privacyPolicy: false,
  },
  clientNotes: "",
};

type FormState = typeof initialForm;
type SectionKey = keyof Pick<FormState, "personalData" | "contactData" | "addressData" | "serviceConfirmation" | "paymentData" | "imageUseConsent" | "minorData" | "witnessData">;
type PackageSnapshot = {
  packageId?: string;
  id?: string;
  packageKey?: string;
  packageName?: string;
  name?: string;
  serviceType?: string;
  category?: string;
  price?: number;
  priceCents?: number;
  photosIncluded?: number | string;
  duration?: string;
  description?: string;
  installments?: string | null;
  includedItems?: string[];
  includes?: string[];
  inclusions?: string[];
  conditions?: string[];
  paymentRules?: string[];
  extras?: string[];
};

type CommercialPackage = {
  id: string;
  packageKey: string;
  name: string;
  category: string;
  serviceType: string;
  description: string;
  priceCents: number;
  price: number;
  photosIncluded: number;
  duration: string;
  isActive: boolean;
  sortOrder: number;
  paymentRules?: string[];
  inclusions?: string[];
  includes?: string[];
  conditions?: string[];
  extras?: string[];
  installments?: string | null;
};

const formatCurrency = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const formatCurrencyFromCents = (value: number) =>
  (value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const centsToMoney = (cents: number, currency = "BRL") =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency });

const maskContractField = (section: SectionKey, field: string, value: string) => {
  if (field.toLowerCase().includes("cpf")) return formatCpf(value);
  if (field.toLowerCase().includes("rg")) return formatRg(value);
  if (
    (section === "contactData" && (field === "phone" || field === "alternatePhone")) ||
    (section === "minorData" && field === "legalGuardianPhone") ||
    (section === "witnessData" && field === "phone")
  ) {
    return formatPhone(value);
  }
  return value;
};

const maskContractSection = <T extends Record<string, any>>(section: SectionKey, data: T): T =>
  Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      typeof value === "string" ? maskContractField(section, key, value) : value,
    ])
  ) as T;

const PAYMENT_PIX_CASH = "PIX à vista — 5% de desconto";
const PAYMENT_PIX_SPLIT = "PIX parcelado — 50% + 50%";
const PAYMENT_CREDIT_CARD = "Cartão de crédito — valor total na reserva";
const paymentMethods = [PAYMENT_PIX_CASH, PAYMENT_PIX_SPLIT, PAYMENT_CREDIT_CARD];

const normalizePaymentMethod = (method?: string | null) => {
  const normalized = normalizeText(method);
  if (!normalized) return "";
  if (normalized.includes("vista")) return PAYMENT_PIX_CASH;
  if (normalized.includes("parcelado") || normalized.includes("50") || normalized.includes("dividido")) return PAYMENT_PIX_SPLIT;
  if (normalized.includes("cartao") || normalized.includes("credito")) return PAYMENT_CREDIT_CARD;
  return "";
};

const paymentConditionText = (method?: string | null) => {
  const normalized = normalizePaymentMethod(method);
  if (normalized === PAYMENT_PIX_CASH) return "O pagamento via Pix à vista possui 5% de desconto e é realizado integralmente no ato da reserva.";
  if (normalized === PAYMENT_PIX_SPLIT) return "O pagamento é dividido em 50% de reserva/sinal na assinatura do contrato e 50% restantes até 24h antes do ensaio.";
  if (normalized === PAYMENT_CREDIT_CARD) return "O pagamento no cartão de crédito é realizado no valor total do serviço no ato da reserva.";
  return "";
};

const asPackageSnapshot = (pkg: any): PackageSnapshot | null => {
  if (!pkg) return null;
  if (pkg.packageName || pkg.packageId || pkg.includedItems) return pkg;
  return {
    packageId: pkg.packageKey ?? String(pkg.id ?? ""),
    id: pkg.packageKey ?? String(pkg.id ?? ""),
    packageKey: pkg.packageKey,
    packageName: pkg.name,
    name: pkg.name,
    serviceType: pkg.serviceType,
    category: pkg.category,
    price: typeof pkg.price === "number" ? pkg.price : Math.round(Number(pkg.priceCents || 0) / 100),
    priceCents: Number(pkg.priceCents || 0),
    photosIncluded: pkg.photosIncluded,
    duration: pkg.duration,
    description: pkg.description,
    installments: pkg.installments,
    includedItems: pkg.inclusions ?? pkg.includes,
    includes: pkg.inclusions ?? pkg.includes,
    conditions: pkg.paymentRules ?? pkg.conditions,
    paymentRules: pkg.paymentRules ?? pkg.conditions,
    extras: pkg.extras,
  };
};

const snapshotList = (snapshot: PackageSnapshot | null, key: "includedItems" | "conditions" | "extras") => {
  if (!snapshot) return [];
  if (key === "includedItems") return snapshot.includedItems ?? snapshot.inclusions ?? snapshot.includes ?? [];
  if (key === "conditions") return snapshot.conditions ?? snapshot.paymentRules ?? [];
  return snapshot[key] ?? [];
};

const normalizeText = (value?: string | null) =>
  (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const findCommercialPackage = (packages: CommercialPackage[], snapshot: PackageSnapshot | null, service?: FormState["serviceConfirmation"]) => {
  const packageId = snapshot?.packageId ?? snapshot?.id ?? service?.selectedPackageId;
  const packageName = snapshot?.packageName ?? snapshot?.name ?? service?.packageName;
  return packages.find((item) =>
    item.id === packageId ||
    item.packageKey === packageId ||
    normalizeText(item.name) === normalizeText(packageName) ||
    normalizeText(item.packageKey) === normalizeText(packageId)
  ) ?? null;
};

const parseCurrencyValue = (value?: string | number | null) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (!value) return null;
  const normalized = String(value)
    .replace(/[^\d,.-]/g, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

const currencyToCents = (value?: string | number | null) => {
  const parsed = parseCurrencyValue(value);
  return parsed === null ? null : Math.round(parsed * 100);
};

const paymentPlan = (originalValue?: string | number | null, method?: string | null) => {
  const originalCents = currencyToCents(originalValue) ?? 0;
  const normalized = normalizePaymentMethod(method);
  if (!originalCents || !normalized) {
    return {
      method: normalized,
      originalValue: originalCents ? formatCurrencyFromCents(originalCents) : "",
      totalValue: originalCents ? formatCurrencyFromCents(originalCents) : "",
      discountPercent: "",
      discountValue: "",
      reservationValue: "",
      remainingValue: "",
      conditions: paymentConditionText(normalized),
    };
  }
  const discountCents = normalized === PAYMENT_PIX_CASH ? Math.round(originalCents * 0.05) : 0;
  const finalCents = originalCents - discountCents;
  const reservationCents =
    normalized === PAYMENT_PIX_SPLIT
      ? Math.round(finalCents / 2)
      : finalCents;
  const remainingCents =
    normalized === PAYMENT_PIX_SPLIT
      ? Math.max(0, finalCents - reservationCents)
      : 0;
  return {
    method: normalized,
    originalValue: formatCurrencyFromCents(originalCents),
    totalValue: formatCurrencyFromCents(finalCents),
    discountPercent: discountCents ? "5%" : "",
    discountValue: discountCents ? formatCurrencyFromCents(discountCents) : "",
    reservationValue: formatCurrencyFromCents(reservationCents),
    remainingValue: formatCurrencyFromCents(remainingCents),
    conditions: paymentConditionText(normalized),
  };
};

const halfCurrencyLabel = (value?: string | number | null) => {
  const parsed = parseCurrencyValue(value);
  return parsed === null ? "" : formatCurrency(Math.round(parsed / 2));
};

const packageTypeLabel = (category?: string, name?: string) => {
  const categoryText = (category || "Pacote contratado").toUpperCase();
  const normalizedName = normalizeText(name);
  const packageKind = normalizedName.includes("meia diaria")
    ? `Meia Diária ${normalizedName.includes("premium") ? "Premium" : "Editorial"}`
    : normalizedName.includes("diaria")
      ? `Diária ${normalizedName.includes("premium") ? "Premium" : "Editorial"}`
      : [
          normalizedName.includes("street") ? "Street" : "",
          normalizedName.includes("studio") ? "Studio" : "",
          normalizedName.includes("essencial") ? "Essencial" : "",
          normalizedName.includes("editorial") ? "Editorial" : "",
          normalizedName.includes("premium") ? "Premium" : "",
        ].filter(Boolean).join(" ");
  return packageKind ? `${categoryText} · ${packageKind.toUpperCase()}` : categoryText;
};

const ContractForm = ({ standalone = false }: { standalone?: boolean }) => {
  const { token } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isSuccessRoute = location.pathname.endsWith("/sucesso");
  const [form, setForm] = useState<FormState>(initialForm);
  const [context, setContext] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(!standalone);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(isSuccessRoute);
  const [error, setError] = useState("");
  const [commercialPackages, setCommercialPackages] = useState<CommercialPackage[]>([]);
  const [packagesLoading, setPackagesLoading] = useState(standalone);
  const [packagesError, setPackagesError] = useState("");
  const packageSnapshot = useMemo(() => {
    const approvedSnapshot = asPackageSnapshot(context?.quote?.approved?.packageSnapshot);
    if (approvedSnapshot) return approvedSnapshot;
    const localPackage = findCommercialPackage(commercialPackages, null, form.serviceConfirmation);
    if (localPackage) return asPackageSnapshot(localPackage);
    if (form.serviceConfirmation.packageName) {
      return {
        packageId: form.serviceConfirmation.selectedPackageId,
        packageName: form.serviceConfirmation.packageName,
        photosIncluded: form.serviceConfirmation.photosIncluded,
      };
    }
    return null;
  }, [commercialPackages, context, form.serviceConfirmation]);

  useEffect(() => {
    if (isSuccessRoute) {
      setSent(true);
    }
  }, [isSuccessRoute]);

  useEffect(() => {
    if (!standalone) {
      setPackagesLoading(false);
      return;
    }
    let active = true;
    const loadPackages = async () => {
      setPackagesLoading(true);
      setPackagesError("");
      try {
        const res = await api.get("/commercial/public/packages", {
          headers: { "Cache-Control": "no-cache" },
          params: { t: Date.now() },
        });
        const packages = (res.data.packages ?? []) as CommercialPackage[];
        if (!active) return;
        setCommercialPackages(packages.filter((pkg) => pkg.isActive !== false));
        if (!packages.length) {
          setPackagesError("Nenhum pacote ativo está disponível no momento.");
        }
      } catch (err: any) {
        if (!active) return;
        setCommercialPackages([]);
        setPackagesError(err?.response?.data?.message || "Não foi possível carregar os pacotes. Tente novamente em alguns instantes.");
      } finally {
        if (active) setPackagesLoading(false);
      }
    };
    void loadPackages();
    return () => {
      active = false;
    };
  }, [standalone]);

  useEffect(() => {
    const load = async () => {
      if (standalone) return;
      if (!token) {
        setError("Link privado inválido.");
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      try {
        const res = await api.get(`/contracts/form/${token}`);
        const data = res.data.form;
        setContext(data);
        const response = data.currentResponse;
        const approved = data.quote?.approved ?? {};
        const method = normalizePaymentMethod(response?.paymentData?.method || response?.serviceConfirmation?.paymentMethod || "");
        const originalValue = response?.paymentData?.originalValue || response?.serviceConfirmation?.originalValue || approved.approvedValue || (data.quote?.totalCents ? centsToMoney(data.quote.totalCents, data.quote.currency) : response?.serviceConfirmation?.approvedValue || "");
        const plan = paymentPlan(originalValue, method);

        setForm((prev) => ({
          ...prev,
          personalData: maskContractSection("personalData", { ...prev.personalData, fullName: data.client?.name || "", ...(response?.personalData ?? {}) }),
          contactData: maskContractSection("contactData", { ...prev.contactData, phone: data.client?.phone || "", email: data.client?.email || "", ...(response?.contactData ?? {}) }),
          addressData: { ...prev.addressData, ...(response?.addressData ?? {}) },
          serviceConfirmation: {
            ...prev.serviceConfirmation,
            ...(response?.serviceConfirmation ?? {}),
            selectedPackageId: approved.selectedPackageId || response?.serviceConfirmation?.selectedPackageId || `quote-${data.quote?.id || ""}`,
            serviceType: approved.serviceType || response?.serviceConfirmation?.serviceType || "Ensaio",
            packageName: approved.packageName || response?.serviceConfirmation?.packageName || "",
            photosIncluded: approved.photosIncluded || response?.serviceConfirmation?.photosIncluded || "",
            originalValue: plan.originalValue || originalValue,
            approvedValue: plan.totalValue || approved.approvedValue || (data.quote?.totalCents ? centsToMoney(data.quote.totalCents, data.quote.currency) : response?.serviceConfirmation?.approvedValue || ""),
            discountPercent: plan.discountPercent,
            discountValue: plan.discountValue,
            paymentMethod: method,
            reservationValue: plan.reservationValue,
            remainingValue: plan.remainingValue,
            desiredDate: response?.serviceConfirmation?.desiredDate || approved.desiredDate || "",
            desiredPeriod: response?.serviceConfirmation?.desiredPeriod || approved.desiredPeriod || "",
            desiredTime: response?.serviceConfirmation?.desiredTime || approved.desiredTime || "",
            location: response?.serviceConfirmation?.location || approved.location || "",
            locationAddress: response?.serviceConfirmation?.locationAddress || approved.locationAddress || "",
            peopleCount: response?.serviceConfirmation?.peopleCount || approved.peopleCount || "",
            photographedNames: response?.serviceConfirmation?.photographedNames || approved.photographedNames || "",
          },
          paymentData: {
            ...prev.paymentData,
            ...(response?.paymentData ?? {}),
            method,
            originalValue: plan.originalValue || originalValue,
            totalValue: plan.totalValue,
            discountPercent: plan.discountPercent,
            discountValue: plan.discountValue,
            reservationValue: plan.reservationValue,
            remainingValue: plan.remainingValue,
            conditions: plan.conditions || response?.paymentData?.conditions || "",
          },
          imageUseConsent: { ...prev.imageUseConsent, ...(response?.imageUseConsent ?? {}) },
          minorData: maskContractSection("minorData", { ...prev.minorData, ...(response?.minorData ?? {}) }),
          witnessData: maskContractSection("witnessData", { ...prev.witnessData, ...(response?.witnessData ?? {}) }),
          budgetConsent: { ...prev.budgetConsent, ...(response?.budgetConsent ?? {}) },
          agendaDeliveryConsent: { ...prev.agendaDeliveryConsent, ...(response?.agendaDeliveryConsent ?? {}) },
          finalConsent: { ...prev.finalConsent, ...(response?.finalConsent ?? response?.consentData ?? {}) },
          clientNotes: response?.clientNotes || "",
        }));
        setSent(Boolean(data.submittedAt));
      } catch (err: any) {
        setError(err?.response?.data?.message || "Formulário indisponível.");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [standalone, token]);

  const applyPackage = (packageId: string) => {
    const selected = commercialPackages.find((item) => item.id === packageId || item.packageKey === packageId);
    if (!selected) return;
    setForm((prev) => {
      const originalValue = formatCurrencyFromCents(selected.priceCents);
      const plan = paymentPlan(originalValue, prev.paymentData.method || prev.serviceConfirmation.paymentMethod);
      return {
        ...prev,
        serviceConfirmation: {
          ...prev.serviceConfirmation,
          selectedPackageId: selected.packageKey || selected.id,
          serviceType: selected.serviceType || "Ensaio",
          packageName: selected.name,
          photosIncluded: String(selected.photosIncluded),
          originalValue,
          approvedValue: plan.totalValue || originalValue,
          discountPercent: plan.discountPercent,
          discountValue: plan.discountValue,
          reservationValue: plan.reservationValue,
          remainingValue: plan.remainingValue,
        },
        paymentData: {
          ...prev.paymentData,
          originalValue,
          totalValue: plan.totalValue || originalValue,
          discountPercent: plan.discountPercent,
          discountValue: plan.discountValue,
          reservationValue: plan.reservationValue,
          remainingValue: plan.remainingValue,
          conditions: plan.conditions || prev.paymentData.conditions,
        },
      };
    });
  };

  const completion = useMemo(() => {
    const required = [
      form.personalData.fullName,
      form.personalData.cpf,
      form.personalData.rg,
      form.personalData.birthDate,
      form.personalData.civilStatus,
      form.personalData.profession,
      form.personalData.nationality,
      form.contactData.phone,
      form.contactData.email,
      form.addressData.zipCode,
      form.addressData.street,
      form.addressData.number,
      form.addressData.neighborhood,
      form.addressData.city,
      form.addressData.state,
      form.serviceConfirmation.packageName,
      form.serviceConfirmation.photosIncluded,
      form.serviceConfirmation.approvedValue,
      form.serviceConfirmation.paymentMethod,
      form.serviceConfirmation.reservationValue,
      form.serviceConfirmation.remainingValue,
      form.serviceConfirmation.location,
      form.serviceConfirmation.peopleCount,
      form.serviceConfirmation.photographedNames,
      form.serviceConfirmation.objective,
      form.paymentData.method,
      form.paymentData.totalValue,
      form.paymentData.reservationValue,
      form.paymentData.remainingValue,
      form.paymentData.conditions,
      form.imageUseConsent.authorization,
      form.imageUseConsent.instagramTag,
      form.minorData.hasMinors,
      form.minorData.hasMinors === "Sim" ? form.minorData.minorName : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.minorBirthDate : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.minorRg || "ok" : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.legalGuardianName : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.legalGuardianCpf : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.legalGuardianRg : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.legalGuardianPhone : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.legalGuardianEmail : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.relationship : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.minorImageAuthorization : "ok",
      form.minorData.hasMinors === "Sim" ? form.minorData.guardianAttendanceAware : "ok",
      form.serviceConfirmation.observations,
      form.witnessData.fullName,
      form.witnessData.cpf,
      form.witnessData.email,
      form.witnessData.phone,
      Object.values(form.budgetConsent).every(Boolean) ? "ok" : "",
      Object.values(form.agendaDeliveryConsent).every(Boolean) ? "ok" : "",
      Object.values(form.finalConsent).every(Boolean) ? "ok" : "",
    ];
    return Math.round((required.filter(Boolean).length / required.length) * 100);
  }, [form]);

  const update = (section: SectionKey, field: string, value: string) => {
    setForm((prev) => ({ ...prev, [section]: { ...prev[section], [field]: maskContractField(section, field, value) } }));
  };

  const updateClientNotes = (value: string) => {
    setForm((prev) => ({ ...prev, clientNotes: value }));
  };

  const applyPaymentMethod = (method: string) => {
    const normalized = normalizePaymentMethod(method);
    setForm((prev) => {
      const originalValue = prev.paymentData.originalValue || prev.serviceConfirmation.originalValue || prev.serviceConfirmation.approvedValue || prev.paymentData.totalValue;
      const plan = paymentPlan(originalValue, normalized);
      return {
        ...prev,
        serviceConfirmation: {
          ...prev.serviceConfirmation,
          originalValue: plan.originalValue || originalValue,
          approvedValue: plan.totalValue || prev.serviceConfirmation.approvedValue,
          discountPercent: plan.discountPercent,
          discountValue: plan.discountValue,
          paymentMethod: normalized,
          reservationValue: plan.reservationValue,
          remainingValue: plan.remainingValue,
        },
        paymentData: {
          ...prev.paymentData,
          method: normalized,
          originalValue: plan.originalValue || originalValue,
          totalValue: plan.totalValue || prev.paymentData.totalValue,
          discountPercent: plan.discountPercent,
          discountValue: plan.discountValue,
          reservationValue: plan.reservationValue,
          remainingValue: plan.remainingValue,
          conditions: plan.conditions,
        },
      };
    });
  };

  const applyApprovedValue = (value: string) => {
    setForm((prev) => {
      const plan = paymentPlan(value, prev.paymentData.method || prev.serviceConfirmation.paymentMethod);
      return {
        ...prev,
        serviceConfirmation: {
          ...prev.serviceConfirmation,
          originalValue: plan.originalValue || value,
          approvedValue: plan.totalValue || value,
          discountPercent: plan.discountPercent,
          discountValue: plan.discountValue,
          reservationValue: plan.reservationValue,
          remainingValue: plan.remainingValue,
        },
        paymentData: {
          ...prev.paymentData,
          originalValue: plan.originalValue || value,
          totalValue: plan.totalValue || value,
          discountPercent: plan.discountPercent,
          discountValue: plan.discountValue,
          reservationValue: plan.reservationValue,
          remainingValue: plan.remainingValue,
          conditions: plan.conditions || prev.paymentData.conditions,
        },
      };
    });
  };

  const toggleBudgetConsent = (field: keyof FormState["budgetConsent"], value: boolean) => {
    setForm((prev) => ({ ...prev, budgetConsent: { ...prev.budgetConsent, [field]: value } }));
  };

  const toggleAgendaDeliveryConsent = (field: keyof FormState["agendaDeliveryConsent"], value: boolean) => {
    setForm((prev) => ({ ...prev, agendaDeliveryConsent: { ...prev.agendaDeliveryConsent, [field]: value } }));
  };

  const toggleFinalConsent = (field: keyof FormState["finalConsent"], value: boolean) => {
    setForm((prev) => ({ ...prev, finalConsent: { ...prev.finalConsent, [field]: value } }));
  };

  const validate = () => {
    if (standalone && packagesLoading) return "Carregando pacotes. Aguarde alguns instantes.";
    if (standalone && packagesError) return packagesError;
    if (!form.personalData.fullName.trim()) return "Informe o nome completo.";
    if (!form.personalData.cpf.trim()) return "Informe o CPF.";
    if (!form.personalData.rg.trim()) return "Informe o RG.";
    if (!form.personalData.birthDate.trim()) return "Informe a data de nascimento.";
    if (!form.personalData.civilStatus.trim()) return "Informe o estado civil.";
    if (!form.personalData.profession.trim()) return "Informe a profissão.";
    if (!form.personalData.nationality.trim()) return "Informe a nacionalidade.";
    if (!form.contactData.phone.trim()) return "Informe o telefone/WhatsApp.";
    if (!form.contactData.email.trim()) return "Informe o e-mail.";
    if (!form.addressData.zipCode.trim() || !form.addressData.street.trim() || !form.addressData.number.trim() || !form.addressData.neighborhood.trim() || !form.addressData.city.trim() || !form.addressData.state.trim()) {
      return "Preencha o endereço completo.";
    }
    if (!form.serviceConfirmation.packageName.trim()) return standalone ? "Selecione o pacote contratado." : "Pacote aprovado indisponível. Peça para a Mayra revisar o orçamento aprovado.";
    if (!form.serviceConfirmation.photosIncluded.trim()) return "Quantidade de fotos indisponível. Peça para a Mayra revisar o orçamento aprovado.";
    if (!form.serviceConfirmation.approvedValue.trim() || !form.serviceConfirmation.reservationValue.trim() || !form.serviceConfirmation.remainingValue.trim()) {
      return "Valores aprovados indisponíveis. Peça para a Mayra revisar o orçamento aprovado.";
    }
    if (!form.serviceConfirmation.paymentMethod.trim()) return "Informe a forma de pagamento combinada.";
    if (!form.serviceConfirmation.location.trim() || !form.serviceConfirmation.peopleCount.trim() || !form.serviceConfirmation.photographedNames.trim() || !form.serviceConfirmation.objective.trim() || !form.serviceConfirmation.observations.trim()) {
      return "Preencha todos os dados de confirmação do serviço.";
    }
    if (!form.paymentData.method.trim() || !form.paymentData.totalValue.trim() || !form.paymentData.reservationValue.trim() || !form.paymentData.remainingValue.trim() || !form.paymentData.conditions.trim()) {
      return "Preencha todos os dados de pagamento para o contrato.";
    }
    if (!form.imageUseConsent.authorization.trim()) return "Informe a autorização de uso de imagem.";
    if (!form.imageUseConsent.instagramTag.trim()) return "Informe se autoriza marcação no Instagram.";
    if (form.imageUseConsent.instagramTag === "Sim" && !form.imageUseConsent.tagInstagram.trim()) return "Informe o Instagram para marcação.";
    if (!form.minorData.hasMinors.trim()) return "Informe se há pessoa menor de idade.";
    if (form.minorData.hasMinors === "Sim" && (!form.minorData.minorName.trim() || !form.minorData.minorBirthDate.trim() || !form.minorData.legalGuardianName.trim() || !form.minorData.legalGuardianCpf.trim() || !form.minorData.legalGuardianRg.trim() || !form.minorData.legalGuardianPhone.trim() || !form.minorData.legalGuardianEmail.trim() || !form.minorData.relationship.trim() || !form.minorData.minorImageAuthorization.trim() || !form.minorData.guardianAttendanceAware.trim())) {
      return "Preencha os dados do menor e responsável legal.";
    }
    if (!form.witnessData.fullName.trim()) return "Informe o nome completo da testemunha.";
    if (!form.witnessData.cpf.trim()) return "Informe o CPF da testemunha.";
    if (!form.witnessData.email.trim()) return "Informe o e-mail da testemunha.";
    if (!form.witnessData.phone.trim()) return "Informe o WhatsApp da testemunha.";
    if (!Object.values(form.budgetConsent).every(Boolean) || !Object.values(form.agendaDeliveryConsent).every(Boolean) || !Object.values(form.finalConsent).every(Boolean)) {
      return "Aceite as declarações obrigatórias.";
    }
    return "";
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }
    setIsSubmitting(true);
    try {
      const endpoint = standalone ? "/contracts/public-formulario" : `/contracts/form/${token}`;
      await api.post(endpoint, {
        ...form,
        website: "",
        serviceConfirmation: {
          ...form.serviceConfirmation,
          serviceType: "Ensaio",
        },
      });
      setSent(true);
      const successPath = standalone
        ? "/formulario/sucesso"
        : `/contrato/formulario/${token}/sucesso`;
      navigate(successPath, { replace: true });
    } catch (err: any) {
      setError(err?.response?.data?.message || "Não foi possível enviar o formulário.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return <main className="flex min-h-dvh items-center justify-center bg-[#050505] text-white"><Loader2 className="animate-spin text-[#f4c7d7]" /></main>;
  }

  if (error && !context && !standalone) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#050505] px-6 py-[calc(1rem+var(--safe-area-top))] text-center text-white mobile-safe-bottom">
        <div className="max-w-lg rounded-[32px] border border-white/[0.08] bg-[#0b0b0b]/95 p-8 shadow-[0_30px_90px_rgba(0,0,0,0.42)]">
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#f4c7d7]">Link privado</p>
          <h1 className="mt-3 text-3xl font-black uppercase italic">Formulário indisponível</h1>
          <p className="mt-4 text-sm leading-7 text-white/55">{error}</p>
        </div>
      </main>
    );
  }

  if (sent) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#050505] px-6 py-[calc(1rem+var(--safe-area-top))] text-center text-white mobile-safe-bottom">
        <div className="max-w-xl rounded-[32px] border border-white/[0.08] bg-[#0b0b0b]/95 p-8 shadow-[0_30px_90px_rgba(0,0,0,0.42)]">
          <CheckCircle2 className="mx-auto text-[#f4c7d7]" size={44} />
          <p className="mt-6 text-[10px] font-black uppercase tracking-[0.24em] text-[#f4c7d7]">Dados recebidos</p>
          <h1 className="mt-3 text-4xl font-black uppercase italic">Obrigada</h1>
          <p className="mt-4 text-sm leading-7 text-white/55">Dados recebidos. A Mayra vai revisar as informações contratuais antes de liberar o contrato oficial para assinatura.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-[#050505] text-white">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_18%_0%,rgba(244,199,215,0.08),transparent_34%),radial-gradient(circle_at_85%_12%,rgba(157,79,97,0.08),transparent_28%),linear-gradient(180deg,rgba(255,255,255,0.035),transparent_32%)]" />
      <div className="relative mx-auto grid max-w-7xl grid-cols-1 gap-5 px-4 pb-[calc(1rem+var(--safe-area-bottom))] pt-[calc(1rem+var(--safe-area-top))] sm:px-5 sm:py-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-8 lg:px-8">
        <aside className="lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]">
          <div className="flex h-full flex-col justify-between gap-6 rounded-[28px] border border-white/[0.08] bg-[#0b0a0a] p-5 text-white shadow-[0_24px_80px_rgba(0,0,0,0.45)] sm:rounded-[32px] sm:p-7">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[#f4c7d7]">Contrato Mayra Balboni</p>
              <h1 className="mt-4 text-3xl font-black uppercase italic leading-none tracking-tight sm:text-4xl">Formulário de contrato</h1>
              <p className="mt-4 text-sm leading-7 text-white/50 sm:mt-5">
                Formulário público para dados jurídicos, pacote contratado, testemunha e confirmação do ensaio. Este formulário não assina contrato, não confirma agenda e não libera pagamento.
              </p>
            </div>
            <div>
              <div className="mb-3 flex justify-between text-[10px] font-black uppercase tracking-[0.2em] text-white/45"><span>Completude</span><span>{completion}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-[#f4c7d7]" style={{ width: `${completion}%` }} /></div>
              <div className="mt-6 rounded-[24px] border border-white/10 bg-white/[0.03] p-4">
                <ShieldCheck size={16} className="mb-2 text-[#f4c7d7]" />
                <p className="text-xs leading-6 text-white/45">CPF, RG, endereço e testemunha são enviados apenas ao backend. Nada sensível é salvo na URL.</p>
              </div>
              <LegalLinks
                className="mt-5 flex flex-wrap gap-3"
                linkClassName="text-[9px] font-black uppercase tracking-[0.16em] text-white/30 transition hover:text-white"
              />
            </div>
          </div>
        </aside>

        <form onSubmit={submit} className="space-y-4 pb-[calc(5rem+var(--safe-area-bottom))] sm:space-y-5">
          <Section eyebrow="01" title="Dados pessoais" description="Dados jurídicos da contratante.">
            <Field label="Nome completo *"><input required value={form.personalData.fullName} onChange={(e) => update("personalData", "fullName", e.target.value)} /></Field>
            <Grid>
              <Field label="CPF *"><input required inputMode="numeric" maxLength={14} value={form.personalData.cpf} onChange={(e) => update("personalData", "cpf", e.target.value)} /></Field>
              <Field label="RG / Órgão emissor *"><input required inputMode="text" maxLength={12} value={form.personalData.rg} onChange={(e) => update("personalData", "rg", e.target.value)} /></Field>
              <Field label="Nascimento *"><input required type="date" value={form.personalData.birthDate} onChange={(e) => update("personalData", "birthDate", e.target.value)} /></Field>
              <Field label="Estado civil *"><input required value={form.personalData.civilStatus} onChange={(e) => update("personalData", "civilStatus", e.target.value)} /></Field>
              <Field label="Profissão *"><input required value={form.personalData.profession} onChange={(e) => update("personalData", "profession", e.target.value)} /></Field>
              <Field label="Nacionalidade *"><input required value={form.personalData.nationality} onChange={(e) => update("personalData", "nationality", e.target.value)} /></Field>
            </Grid>
          </Section>

          <Section eyebrow="02" title="Contato e endereço" description="Dados que irão para a elaboração do contrato.">
            <Grid>
              <Field label="WhatsApp *"><input required inputMode="numeric" maxLength={15} value={form.contactData.phone} onChange={(e) => update("contactData", "phone", e.target.value)} /></Field>
              <Field label="Telefone alternativo"><input inputMode="numeric" maxLength={15} value={form.contactData.alternatePhone} onChange={(e) => update("contactData", "alternatePhone", e.target.value)} /></Field>
              <Field label="E-mail *"><input required type="email" value={form.contactData.email} onChange={(e) => update("contactData", "email", e.target.value)} /></Field>
              <Field label="Instagram"><input value={form.contactData.instagram} onChange={(e) => update("contactData", "instagram", e.target.value)} /></Field>
              <Field label="CEP *"><input required value={form.addressData.zipCode} onChange={(e) => update("addressData", "zipCode", e.target.value)} /></Field>
              <Field label="Rua *"><input required value={form.addressData.street} onChange={(e) => update("addressData", "street", e.target.value)} /></Field>
              <Field label="Número *"><input required value={form.addressData.number} onChange={(e) => update("addressData", "number", e.target.value)} /></Field>
              <Field label="Complemento"><input value={form.addressData.complement} onChange={(e) => update("addressData", "complement", e.target.value)} /></Field>
              <Field label="Bairro *"><input required value={form.addressData.neighborhood} onChange={(e) => update("addressData", "neighborhood", e.target.value)} /></Field>
              <Field label="Cidade *"><input required value={form.addressData.city} onChange={(e) => update("addressData", "city", e.target.value)} /></Field>
              <Field label="Estado *"><input required maxLength={2} value={form.addressData.state} onChange={(e) => update("addressData", "state", e.target.value.toUpperCase())} /></Field>
            </Grid>
          </Section>

          <Section
            eyebrow="03"
            title="Pacote contratado"
            description={standalone ? "Informe o pacote e o valor que já foram combinados com a Mayra." : "Confirmação do pacote aprovado no orçamento."}
          >
            {!standalone && !form.serviceConfirmation.packageName ? (
              <div className="rounded-[26px] border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 p-6">
                <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#f4c7d7]">Orçamento aprovado pendente</p>
                <p className="mt-3 text-xl font-black uppercase italic">Pacote ainda não vinculado a um orçamento aprovado.</p>
                <p className="mt-3 text-sm font-semibold leading-7 text-white/55">Entre em contato com a Mayra antes de preencher este formulário.</p>
              </div>
            ) : (
              <ApprovedPackagePanel
                snapshot={packageSnapshot}
                service={form.serviceConfirmation}
                payment={form.paymentData}
                standalone={standalone}
                commercialPackages={commercialPackages}
                confirmed={form.budgetConsent.packageAware}
                onConfirm={(value) => toggleBudgetConsent("packageAware", value)}
              />
            )}

            {standalone ? (
              <ReferencePackagesTable
                selectedPackageId={form.serviceConfirmation.selectedPackageId}
                packages={commercialPackages}
                isLoading={packagesLoading}
                error={packagesError}
                onApply={applyPackage}
              />
            ) : null}
          </Section>

          <Section eyebrow="04" title="Serviço contratado" description="Confirme os dados aprovados para preencher o contrato oficial.">
            <Grid>
              <Field label="Tipo de ensaio contratado *"><input required readOnly={!standalone} value={form.serviceConfirmation.serviceType} onChange={(e) => update("serviceConfirmation", "serviceType", e.target.value)} /></Field>
              <Field label="Pacote aprovado *"><input required readOnly={!standalone} value={form.serviceConfirmation.packageName} onChange={(e) => update("serviceConfirmation", "packageName", e.target.value)} /></Field>
              <Field label="Fotos inclusas *"><input required readOnly={!standalone} value={form.serviceConfirmation.photosIncluded} onChange={(e) => update("serviceConfirmation", "photosIncluded", e.target.value)} /></Field>
              <Field label="Valor aprovado *"><input required readOnly={!standalone} value={form.serviceConfirmation.approvedValue} onChange={(e) => applyApprovedValue(e.target.value)} /></Field>
              <Field label="Forma de pagamento combinada *">
                <select required value={form.serviceConfirmation.paymentMethod} onChange={(e) => {
                  applyPaymentMethod(e.target.value);
                }}>
                  <option value="">Selecione</option>
                  {paymentMethods.map((item) => <option key={item}>{item}</option>)}
                </select>
              </Field>
              <Field label={normalizePaymentMethod(form.serviceConfirmation.paymentMethod) === PAYMENT_PIX_CASH || normalizePaymentMethod(form.serviceConfirmation.paymentMethod) === PAYMENT_CREDIT_CARD ? "Pagamento inicial - ato da reserva *" : "Reserva/sinal - 50% na assinatura *"}><input required readOnly value={form.serviceConfirmation.reservationValue} /></Field>
              <Field label={normalizePaymentMethod(form.serviceConfirmation.paymentMethod) === PAYMENT_PIX_SPLIT ? "Restante - 50% até 24h antes *" : "Restante *"}><input required readOnly value={form.serviceConfirmation.remainingValue} /></Field>
              <div className="rounded-[22px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/10 p-4 text-sm font-semibold leading-6 text-white/60 md:col-span-2 xl:col-span-3">
                A data e o horário do ensaio não são preenchidos neste formulário. A Mayra enviará um link privado de agenda para escolha conforme disponibilidade.
              </div>
              <Field label="Local do ensaio *"><input required value={form.serviceConfirmation.location} onChange={(e) => update("serviceConfirmation", "location", e.target.value)} /></Field>
              <Field label="Endereço do local, se diferente"><input value={form.serviceConfirmation.locationAddress} onChange={(e) => update("serviceConfirmation", "locationAddress", e.target.value)} /></Field>
              <Field label="Quantidade de pessoas fotografadas *"><input required type="number" min="1" value={form.serviceConfirmation.peopleCount} onChange={(e) => update("serviceConfirmation", "peopleCount", e.target.value)} /></Field>
              <Field label="Nome das pessoas fotografadas *"><input required value={form.serviceConfirmation.photographedNames} onChange={(e) => update("serviceConfirmation", "photographedNames", e.target.value)} /></Field>
              <Field label="Objetivo do ensaio *"><input required value={form.serviceConfirmation.objective} onChange={(e) => update("serviceConfirmation", "objective", e.target.value)} /></Field>
            </Grid>
            <Field label="Observações importantes *"><textarea required rows={4} value={form.serviceConfirmation.observations} onChange={(e) => update("serviceConfirmation", "observations", e.target.value)} /></Field>
          </Section>

          <Section eyebrow="05" title="Pagamento" description="Condições combinadas para constar no contrato.">
            <Grid>
              <Field label="Forma de pagamento escolhida *">
                <select required value={form.paymentData.method} onChange={(e) => {
                  applyPaymentMethod(e.target.value);
                }}>
                  <option value="">Selecione</option>
                  {paymentMethods.map((item) => <option key={item}>{item}</option>)}
                </select>
              </Field>
              <Field label="Valor original do pacote *"><input required readOnly value={form.paymentData.originalValue || form.serviceConfirmation.originalValue || form.paymentData.totalValue || form.serviceConfirmation.approvedValue} /></Field>
              <Field label="Desconto aplicado"><input readOnly value={form.paymentData.discountValue || "Sem desconto"} /></Field>
              <Field label="Valor final do serviço *"><input required readOnly value={form.paymentData.totalValue || form.serviceConfirmation.approvedValue} /></Field>
              <Field label={normalizePaymentMethod(form.paymentData.method) === PAYMENT_PIX_CASH || normalizePaymentMethod(form.paymentData.method) === PAYMENT_CREDIT_CARD ? "Pagamento inicial - ato da reserva *" : "Reserva/sinal - 50% na assinatura *"}><input required readOnly value={form.paymentData.reservationValue || form.serviceConfirmation.reservationValue} /></Field>
              <Field label={normalizePaymentMethod(form.paymentData.method) === PAYMENT_PIX_SPLIT ? "Restante - 50% até 24h antes *" : "Restante *"}><input required readOnly value={form.paymentData.remainingValue || form.serviceConfirmation.remainingValue} /></Field>
              <div className="rounded-[22px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/10 p-4 text-sm font-semibold leading-6 text-white/60 md:col-span-2 xl:col-span-3">
                {paymentConditionText(form.paymentData.method) || "Escolha a forma de pagamento para calcular as condições acordadas."}
              </div>
            </Grid>
            <Field label="Condições acordadas *"><textarea required rows={4} value={form.paymentData.conditions} onChange={(e) => update("paymentData", "conditions", e.target.value)} /></Field>
          </Section>

          <Section eyebrow="06" title="Uso de imagem" description="Autorização separada para portfólio, redes e marcação.">
            <p className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 text-sm leading-7 text-white/55">A autorização de uso de imagem permite que algumas fotos sejam utilizadas no portfólio, redes sociais e materiais de divulgação da fotógrafa, sempre com curadoria e respeito à imagem da cliente.</p>
            <Grid>
              <Field label="Autoriza uso das imagens? *">
                <select required value={form.imageUseConsent.authorization} onChange={(e) => update("imageUseConsent", "authorization", e.target.value)}>
                  <option value="">Selecione</option>
                  <option>Sim</option>
                  <option>Não</option>
                  <option>Quero conversar antes</option>
                </select>
              </Field>
              <Field label="Autoriza marcação no Instagram? *">
                <select required value={form.imageUseConsent.instagramTag} onChange={(e) => update("imageUseConsent", "instagramTag", e.target.value)}>
                  <option value="">Selecione</option>
                  <option>Sim</option>
                  <option>Não</option>
                </select>
              </Field>
              <Field label="Instagram para marcação"><input value={form.imageUseConsent.tagInstagram} onChange={(e) => update("imageUseConsent", "tagInstagram", e.target.value)} /></Field>
            </Grid>
          </Section>

          <Section eyebrow="07" title="Menores de idade" description="Preencha apenas quando houver menor fotografado.">
            <Grid>
              <Field label="Alguma pessoa fotografada é menor de idade? *">
                <select required value={form.minorData.hasMinors} onChange={(e) => update("minorData", "hasMinors", e.target.value)}>
                  <option value="">Selecione</option>
                  <option>Sim</option>
                  <option>Não</option>
                </select>
              </Field>
              {form.minorData.hasMinors === "Sim" ? (
                <>
                  <Field label="Nome do menor *"><input required value={form.minorData.minorName} onChange={(e) => update("minorData", "minorName", e.target.value)} /></Field>
                  <Field label="Nascimento do menor *"><input required type="date" value={form.minorData.minorBirthDate} onChange={(e) => update("minorData", "minorBirthDate", e.target.value)} /></Field>
                  <Field label="RG do menor, se houver"><input inputMode="text" maxLength={12} value={form.minorData.minorRg} onChange={(e) => update("minorData", "minorRg", e.target.value)} /></Field>
                  <Field label="Responsável legal *"><input required value={form.minorData.legalGuardianName} onChange={(e) => update("minorData", "legalGuardianName", e.target.value)} /></Field>
                  <Field label="CPF do responsável *"><input required inputMode="numeric" maxLength={14} value={form.minorData.legalGuardianCpf} onChange={(e) => update("minorData", "legalGuardianCpf", e.target.value)} /></Field>
                  <Field label="RG do responsável *"><input required inputMode="text" maxLength={12} value={form.minorData.legalGuardianRg} onChange={(e) => update("minorData", "legalGuardianRg", e.target.value)} /></Field>
                  <Field label="Grau de parentesco *"><input required value={form.minorData.relationship} onChange={(e) => update("minorData", "relationship", e.target.value)} /></Field>
                  <Field label="Telefone/WhatsApp do responsável *"><input required inputMode="numeric" maxLength={15} value={form.minorData.legalGuardianPhone} onChange={(e) => update("minorData", "legalGuardianPhone", e.target.value)} /></Field>
                  <Field label="E-mail do responsável *"><input required type="email" value={form.minorData.legalGuardianEmail} onChange={(e) => update("minorData", "legalGuardianEmail", e.target.value)} /></Field>
                  <Field label="Uso de imagem do menor *">
                    <select required value={form.minorData.minorImageAuthorization} onChange={(e) => update("minorData", "minorImageAuthorization", e.target.value)}>
                      <option value="">Selecione</option>
                      <option>Sim</option>
                      <option>Não</option>
                    </select>
                  </Field>
                  <Field label="Acompanhamento do responsável *">
                    <select required value={form.minorData.guardianAttendanceAware} onChange={(e) => update("minorData", "guardianAttendanceAware", e.target.value)}>
                      <option value="">Selecione</option>
                      <option>Sim, estou ciente</option>
                    </select>
                  </Field>
                </>
              ) : null}
            </Grid>
          </Section>

          <Section eyebrow="08" title="Testemunha" description="Dados obrigatórios para o contrato.">
            <Grid>
              <Field label="Nome completo da testemunha *"><input required value={form.witnessData.fullName} onChange={(e) => update("witnessData", "fullName", e.target.value)} /></Field>
              <Field label="CPF da testemunha *"><input required inputMode="numeric" maxLength={14} value={form.witnessData.cpf} onChange={(e) => update("witnessData", "cpf", e.target.value)} /></Field>
              <Field label="E-mail da testemunha *"><input required type="email" value={form.witnessData.email} onChange={(e) => update("witnessData", "email", e.target.value)} /></Field>
              <Field label="WhatsApp da testemunha *"><input required inputMode="numeric" maxLength={15} value={form.witnessData.phone} onChange={(e) => update("witnessData", "phone", e.target.value)} /></Field>
            </Grid>
          </Section>

          <Section eyebrow="09" title="Agenda e entrega" description="Confirmações sobre reserva, seleção e prazo de entrega.">
            <Consent checked={form.budgetConsent.photosAware} onChange={(v) => toggleBudgetConsent("photosAware", v)} label="Confirmo que estou ciente da quantidade de fotos inclusas. *" />
            <Consent checked={form.budgetConsent.reserveAware} onChange={(v) => toggleBudgetConsent("reserveAware", v)} label="Confirmo que estou ciente da condição de pagamento escolhida, incluindo valor pago no ato da reserva e eventual restante. *" />
            <Consent checked={form.budgetConsent.dateConfirmationAware} onChange={(v) => toggleBudgetConsent("dateConfirmationAware", v)} label="Confirmo que a data só será oficialmente confirmada após contrato assinado e pagamento confirmado. *" />
            <Consent checked={form.agendaDeliveryConsent.temporaryReservationAware} onChange={(v) => toggleAgendaDeliveryConsent("temporaryReservationAware", v)} label="Estou ciente de que a data será escolhida posteriormente em link privado enviado pela Mayra e ficará apenas pré-reservada até assinatura do contrato e confirmação do pagamento. *" />
            <Consent checked={form.agendaDeliveryConsent.dateReleaseAware} onChange={(v) => toggleAgendaDeliveryConsent("dateReleaseAware", v)} label="Estou ciente de que a data pode ser liberada caso contrato/pagamento não sejam concluídos dentro do prazo informado. *" />
            <Consent checked={form.agendaDeliveryConsent.selectionGalleryAware} onChange={(v) => toggleAgendaDeliveryConsent("selectionGalleryAware", v)} label="Estou ciente de que a seleção das fotos será feita em galeria de escolha. *" />
            <Consent checked={form.agendaDeliveryConsent.deliveryDeadlineAware} onChange={(v) => toggleAgendaDeliveryConsent("deliveryDeadlineAware", v)} label="Estou ciente de que o prazo de entrega é de até 5 dias úteis após a seleção das fotos. *" />
            <Consent checked={form.agendaDeliveryConsent.onlineDeliveryAware} onChange={(v) => toggleAgendaDeliveryConsent("onlineDeliveryAware", v)} label="Estou ciente de que as fotos finais serão entregues em galeria online/link privado. *" />
          </Section>

          <Section eyebrow="10" title="Observações e aceites finais" description="Aceites necessários para elaboração e revisão do contrato.">
            <Field label="Informação importante para constar no contrato"><textarea rows={4} value={form.clientNotes} onChange={(e) => updateClientNotes(e.target.value)} /></Field>
            <Consent checked={form.finalConsent.truthfulData} onChange={(v) => toggleFinalConsent("truthfulData", v)} label="Confirmo que os dados informados são verdadeiros. *" />
            <Consent checked={form.finalConsent.contractUse} onChange={(v) => toggleFinalConsent("contractUse", v)} label="Autorizo o uso dos dados para elaboração do contrato de prestação de serviços fotográficos. *" />
            <Consent checked={form.finalConsent.dataProcessing} onChange={(v) => toggleFinalConsent("dataProcessing", v)} label="Autorizo o tratamento dos dados para fins contratuais. *" />
            <Consent checked={form.finalConsent.contractGenerationAware} onChange={(v) => toggleFinalConsent("contractGenerationAware", v)} label="Estou ciente de que o contrato será gerado com base nas informações preenchidas neste formulário. *" />
            <Consent checked={form.finalConsent.adminApprovalAware} onChange={(v) => toggleFinalConsent("adminApprovalAware", v)} label="Estou ciente de que o contrato será enviado para revisão/assinatura somente após aprovação da fotógrafa. *" />
            <Consent checked={form.finalConsent.privacyPolicy} onChange={(v) => toggleFinalConsent("privacyPolicy", v)} label="Li e aceito a Política de Privacidade. *" />
          </Section>

          {error ? <div className="rounded-2xl border border-red-400/25 bg-red-500/10 p-4 text-sm font-bold text-red-100">{error}</div> : null}

          <Button disabled={isSubmitting} className="h-14 w-full rounded-[22px] bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.18em] text-[#15110f] shadow-[0_18px_50px_rgba(244,199,215,0.18)] hover:bg-[#ffd9e6] disabled:opacity-60 sm:tracking-[0.22em]">
            {isSubmitting ? <Loader2 className="mr-2 animate-spin" size={16} /> : <Send className="mr-2" size={16} />}
            Enviar dados contratuais
          </Button>
        </form>
      </div>
    </main>
  );
};

const Section = ({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children: ReactNode }) => (
  <section className="rounded-[24px] border border-white/[0.08] bg-[#0b0b0b]/92 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.36)] backdrop-blur sm:rounded-[30px] sm:p-5 md:p-7">
    <div className="mb-6 flex items-start gap-4">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#f4c7d7]/20 bg-[#f4c7d7]/12 text-[10px] font-black text-[#f4c7d7]">{eyebrow}</div>
      <div>
        <h2 className="text-xl font-black uppercase italic tracking-tight sm:text-2xl">{title}</h2>
        <p className="mt-1 text-sm leading-6 text-white/45">{description}</p>
      </div>
    </div>
    <div className="space-y-4">{children}</div>
  </section>
);

const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>;

const Field = ({ label, children }: { label: string; children: ReactElement }) => (
  <label className="block">
    <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.18em] text-white/50">{label}</span>
    <div className="[&_input]:h-12 [&_input]:w-full [&_input]:min-w-0 [&_input]:rounded-2xl [&_input]:border [&_input]:border-white/10 [&_input]:bg-[#090909] [&_input]:px-4 [&_input]:text-base [&_input]:font-semibold [&_input]:text-white [&_input]:outline-none [&_input]:transition [&_input]:placeholder:text-white/25 [&_input]:read-only:bg-white/[0.045] [&_input]:read-only:text-white/55 [&_input]:focus:border-[#f4c7d7] [&_input]:focus:ring-2 [&_input]:focus:ring-[#f4c7d7]/15 [&_select]:h-12 [&_select]:w-full [&_select]:min-w-0 [&_select]:rounded-2xl [&_select]:border [&_select]:border-white/10 [&_select]:bg-[#090909] [&_select]:px-4 [&_select]:text-base [&_select]:font-semibold [&_select]:text-white [&_select]:outline-none [&_select]:transition [&_select]:focus:border-[#f4c7d7] [&_select]:focus:ring-2 [&_select]:focus:ring-[#f4c7d7]/15 [&_option]:bg-[#090909] [&_option]:text-white [&_textarea]:w-full [&_textarea]:min-w-0 [&_textarea]:rounded-2xl [&_textarea]:border [&_textarea]:border-white/10 [&_textarea]:bg-[#090909] [&_textarea]:p-4 [&_textarea]:text-base [&_textarea]:font-semibold [&_textarea]:text-white [&_textarea]:outline-none [&_textarea]:transition [&_textarea]:placeholder:text-white/25 [&_textarea]:focus:border-[#f4c7d7] [&_textarea]:focus:ring-2 [&_textarea]:focus:ring-[#f4c7d7]/15 sm:[&_input]:text-sm sm:[&_select]:text-sm sm:[&_textarea]:text-sm">
      {children}
    </div>
  </label>
);

const Consent = ({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) => (
  <label className="flex cursor-pointer gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 text-sm font-semibold leading-6 text-white/65 transition hover:border-[#f4c7d7]/30 hover:bg-white/[0.055]">
    <input required type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-[#f4c7d7]" />
    <span>{label}</span>
  </label>
);

const PackageSpec = ({ label, value, highlight = false }: { label: string; value?: string | number | null; highlight?: boolean }) => (
  <div className={`min-h-[118px] rounded-[20px] border p-4 transition ${highlight ? "border-[#f4c7d7]/30 bg-[#f4c7d7]/12 shadow-[0_18px_45px_rgba(244,199,215,0.08)]" : "border-white/[0.08] bg-white/[0.035]"}`}>
    <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/38">{label}</p>
    <p className={`mt-3 break-words font-black leading-tight ${highlight ? "text-2xl text-[#f4c7d7]" : "text-lg text-white"}`}>{value || "Não informado"}</p>
  </div>
);

const PackageList = ({ title, items }: { title: string; items: string[] }) => (
  <div className="rounded-[24px] border border-white/[0.08] bg-[#090909] p-5 shadow-[0_20px_55px_rgba(0,0,0,0.22)] sm:p-6">
    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#f4c7d7]">{title}</p>
    {items.length ? (
      <ul className="mt-5 space-y-3 text-sm font-semibold leading-6 text-white/64">
        {items.map((item) => (
          <li key={item} className="flex gap-3">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#f4c7d7] shadow-[0_0_16px_rgba(244,199,215,0.35)]" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="mt-4 text-sm font-semibold leading-6 text-white/45">As especificações completas serão carregadas da Quote aprovada.</p>
    )}
  </div>
);

const ApprovedPackagePanel = ({
  snapshot,
  service,
  payment,
  standalone,
  commercialPackages,
  confirmed,
  onConfirm,
}: {
  snapshot: PackageSnapshot | null;
  service: FormState["serviceConfirmation"];
  payment: FormState["paymentData"];
  standalone: boolean;
  commercialPackages: CommercialPackage[];
  confirmed: boolean;
  onConfirm: (value: boolean) => void;
}) => {
  const commercialPackage = findCommercialPackage(commercialPackages, snapshot, service);
  const packageName = snapshot?.packageName ?? snapshot?.name ?? service.packageName ?? commercialPackage?.name;
  const photosIncluded = service.photosIncluded || snapshot?.photosIncluded || commercialPackage?.photosIncluded;
  const snapshotPrice = typeof snapshot?.priceCents === "number"
    ? formatCurrencyFromCents(snapshot.priceCents)
    : typeof snapshot?.price === "number"
      ? formatCurrency(snapshot.price)
      : "";
  const priceLabel = service.approvedValue || payment.totalValue || snapshotPrice || (commercialPackage ? formatCurrencyFromCents(commercialPackage.priceCents) : "");
  const originalLabel = payment.originalValue || service.originalValue || priceLabel;
  const discountLabel = payment.discountValue || service.discountValue || "";
  const reservationLabel = service.reservationValue || payment.reservationValue || halfCurrencyLabel(priceLabel);
  const remainingLabel = service.remainingValue || payment.remainingValue || halfCurrencyLabel(priceLabel);
  const paymentMethod = service.paymentMethod || payment.method || "Não informado";
  const normalizedPaymentMethod = normalizePaymentMethod(paymentMethod);
  const reservationTitle = normalizedPaymentMethod === PAYMENT_PIX_SPLIT ? "Reserva" : "Pagamento inicial";
  const category = snapshot?.category || commercialPackage?.category;
  const description = snapshot?.description || commercialPackage?.description || "Resumo do pacote aprovado pela Mayra para o contrato.";
  const installments = snapshot?.installments ?? commercialPackage?.installments;
  const duration = snapshot?.duration || commercialPackage?.duration || "Não informado";
  const includedItems = snapshotList(snapshot, "includedItems").length ? snapshotList(snapshot, "includedItems") : (commercialPackage?.inclusions ?? commercialPackage?.includes ?? []);
  const baseConditions = snapshotList(snapshot, "conditions").length ? snapshotList(snapshot, "conditions") : (commercialPackage?.paymentRules ?? commercialPackage?.conditions ?? []);
  const conditions = [
    paymentConditionText(paymentMethod),
    "Entrega: até 5 dias úteis após seleção",
    "Fotos entregues em alta qualidade via galeria online/link",
  ].filter(Boolean).length ? [
    paymentConditionText(paymentMethod),
    "Entrega: até 5 dias úteis após seleção",
    "Fotos entregues em alta qualidade via galeria online/link",
  ].filter(Boolean) : baseConditions;
  const deliveryLabel = (conditions.find((item) => normalizeText(item).includes("entrega")) || "Até 5 dias úteis após seleção").replace(/^Entrega:\s*/i, "");

  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-[30px] border border-[#f4c7d7]/18 bg-[#111]/95 shadow-[0_28px_90px_rgba(0,0,0,0.42)]">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="relative p-5 sm:p-7 lg:p-8">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f4c7d7]/45 to-transparent" />
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#f4c7d7]">{standalone ? "Pacote contratado" : "Pacote aprovado"}</p>
            <h3 className="mt-4 text-3xl font-black uppercase italic leading-[0.95] tracking-tight text-white sm:text-4xl md:text-5xl">{packageName || "Pacote aprovado indisponível"}</h3>
            <p className="mt-4 text-[10px] font-black uppercase tracking-[0.2em] text-white/38">
              {packageTypeLabel(category, packageName)}
            </p>
            <p className="mt-6 max-w-3xl text-sm font-semibold leading-7 text-white/64">
              {description}
            </p>
          </div>

          <div className="border-t border-[#f4c7d7]/16 bg-[#f4c7d7]/10 p-5 sm:p-7 lg:border-l lg:border-t-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/50">Valor aprovado</p>
            <p className="mt-4 break-words text-4xl font-black leading-none text-[#f4c7d7] sm:text-5xl lg:text-4xl">{priceLabel || "Não informado"}</p>
            {discountLabel ? (
              <div className="mt-4 rounded-2xl border border-emerald-300/15 bg-emerald-300/10 p-3 text-xs font-bold leading-5 text-emerald-100/80">
                Valor original: {originalLabel}<br />
                Desconto Pix à vista: {discountLabel}
              </div>
            ) : null}
            {installments ? <p className="mt-3 text-sm font-black uppercase tracking-[0.12em] text-white/48">{installments}</p> : null}
            <div className="mt-6 h-px bg-white/10" />
            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-1">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/35">{reservationTitle}</p>
                <p className="mt-1 text-xl font-black text-white">{reservationLabel || "Não informado"}</p>
              </div>
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/35">Restante</p>
                <p className="mt-1 text-xl font-black text-white">{remainingLabel || "Não informado"}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-white/[0.07] p-5 sm:grid-cols-2 sm:p-7 lg:grid-cols-3">
          <PackageSpec label="Fotos inclusas" value={photosIncluded ? `${photosIncluded} fotos editadas` : ""} />
          <PackageSpec label="Duração" value={duration} />
          <PackageSpec label={normalizedPaymentMethod === PAYMENT_PIX_SPLIT ? "Reserva / sinal" : "Pagamento inicial"} value={reservationLabel} highlight />
          <PackageSpec label="Valor restante" value={remainingLabel} />
          <PackageSpec label="Pagamento combinado" value={paymentMethod} />
          <PackageSpec label="Entrega" value={deliveryLabel} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <PackageList title="O que está incluso" items={includedItems} />
        <PackageList title="Condições gerais" items={conditions} />
      </div>

      <Consent checked={confirmed} onChange={onConfirm} label="Confirmo que li e estou ciente do pacote contratado. *" />
    </div>
  );
};

const ReferencePackagesTable = ({
  selectedPackageId,
  packages,
  isLoading,
  error,
  onApply,
}: {
  selectedPackageId: string;
  packages: CommercialPackage[];
  isLoading: boolean;
  error: string;
  onApply: (packageId: string) => void;
}) => {
  const groupedPackages = packages.reduce<Record<string, CommercialPackage[]>>((acc, item) => {
    acc[item.category || "Pacotes"] = [...(acc[item.category || "Pacotes"] ?? []), item];
    return acc;
  }, {});

  return (
    <details open className="rounded-[26px] border border-white/[0.08] bg-white/[0.035] p-5">
      <summary className="cursor-pointer text-sm font-black uppercase tracking-[0.14em] text-white">
        Escolher pacote combinado
      </summary>
      <p className="mt-3 text-sm font-semibold leading-7 text-white/50">
        Os pacotes abaixo vêm do cadastro comercial atual. Pacotes desativados não aparecem para novos formulários.
      </p>
      {isLoading ? (
        <div className="mt-6 flex items-center gap-3 rounded-[22px] border border-white/10 bg-[#090909] p-5 text-sm font-bold text-white/55">
          <Loader2 className="animate-spin text-[#f4c7d7]" size={16} />
          Carregando pacotes...
        </div>
      ) : error ? (
        <div className="mt-6 rounded-[22px] border border-red-400/25 bg-red-500/10 p-5 text-sm font-bold leading-6 text-red-100">
          {error}
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {Object.entries(groupedPackages).map(([category, items]) => (
            <div key={category}>
              <p className="mb-3 text-[10px] font-black uppercase tracking-[0.22em] text-white/40">{category}</p>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {items.map((pkg) => {
                  const active = selectedPackageId === pkg.packageKey || selectedPackageId === pkg.id;
                  return (
                    <button
                      key={pkg.packageKey || pkg.id}
                      type="button"
                      onClick={() => onApply(pkg.packageKey || pkg.id)}
                      className={`rounded-[24px] border p-5 text-left transition ${active ? "border-[#f4c7d7] bg-[#f4c7d7]/10 shadow-[0_18px_45px_rgba(244,199,215,0.12)]" : "border-white/[0.08] bg-[#090909] hover:border-[#f4c7d7]/40"}`}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className="text-xl font-black uppercase italic">{pkg.name}</p>
                          <p className="mt-1 text-xs font-bold text-white/45">{pkg.photosIncluded} fotos editadas · {pkg.duration}</p>
                        </div>
                        <div className="sm:text-right">
                          <p className="text-2xl font-black text-[#f4c7d7]">{formatCurrencyFromCents(pkg.priceCents)}</p>
                          {pkg.installments ? <p className="text-[10px] font-black uppercase tracking-[0.12em] text-white/35">{pkg.installments}</p> : null}
                        </div>
                      </div>
                      <p className="mt-4 text-sm leading-6 text-white/55">{pkg.description}</p>
                      <p className="mt-4 text-[10px] font-black uppercase tracking-[0.16em] text-[#f4c7d7]">{active ? "Aplicado" : "Aplicar este pacote"}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </details>
  );
};

export default ContractForm;
