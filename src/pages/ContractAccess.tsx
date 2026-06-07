import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, FileSignature, LockKeyhole, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import LegalLinks from "@/components/LegalLinks";
import { getContractTokenFromInput } from "@/lib/contractLinks";

const setMeta = (name: string, content: string) => {
  let meta = document.querySelector(`meta[name="${name}"]`) as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = name;
    document.head.appendChild(meta);
  }
  meta.content = content;
};

const ContractAccess = () => {
  const [code, setCode] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    document.title = "Área de Contratos | Mayra Balboni";
    setMeta("robots", "noindex,nofollow,noarchive");
  }, []);

  const submitClientCode = (event: FormEvent) => {
    event.preventDefault();
    const token = getContractTokenFromInput(code);
    if (!token) {
      toast.error("Informe o código ou cole o link privado recebido.");
      return;
    }
    navigate(`/${encodeURIComponent(token)}`);
  };

  return (
    <div className="min-h-dvh bg-[#050505] text-white">
      <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col justify-center px-5 pb-[calc(2.5rem+var(--safe-area-bottom))] pt-[calc(2.5rem+var(--safe-area-top))] sm:px-8">
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]"
        >
          <div className="rounded-[30px] border border-white/10 bg-white/[0.04] p-6 shadow-[0_24px_90px_rgba(0,0,0,.42)] sm:p-8 lg:p-10">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">
              <FileSignature size={22} />
            </div>
            <p className="mt-8 text-[10px] font-black uppercase tracking-[0.28em] text-[#f4c7d7]/80">Mayra Balboni</p>
            <h1 className="mt-4 text-4xl font-black uppercase italic leading-none tracking-tight sm:text-5xl lg:text-6xl">
              Área de Contratos
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-8 text-white/58">
              Acesse seu contrato, assinatura e status de pagamento.
            </p>
            <div className="mt-8 grid gap-3 text-sm leading-7 text-white/48 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                <ShieldCheck className="mb-3 text-[#f4c7d7]" size={18} />
                Links privados liberam apenas o contrato associado ao código.
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                <LockKeyhole className="mb-3 text-[#f4c7d7]" size={18} />
                A área administrativa exige login da Mayra.
              </div>
            </div>
          </div>

          <div className="grid gap-5">
            <form onSubmit={submitClientCode} className="rounded-[28px] border border-white/10 bg-white/[0.035] p-5 sm:p-6">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/32">Sou cliente</p>
              <h2 className="mt-3 text-2xl font-black uppercase italic">Acessar contrato</h2>
              <p className="mt-3 text-sm leading-7 text-white/45">
                Digite seu código de acesso ou cole o link privado enviado pela Mayra.
              </p>
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Código de acesso"
                autoComplete="off"
                className="mt-5 h-12 rounded-2xl border-white/10 bg-black/20 text-white placeholder:text-white/25"
              />
              <Button type="submit" className="mt-4 h-12 w-full rounded-2xl bg-white font-black uppercase tracking-[0.14em] text-black hover:bg-white/90">
                Acessar contrato
                <ArrowRight className="ml-2" size={16} />
              </Button>
              <p className="mt-4 text-xs leading-6 text-white/35">
                Se você ainda não recebeu seu código, aguarde o envio oficial da Mayra Balboni.
              </p>
            </form>

            <section className="rounded-[28px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/[0.06] p-5 sm:p-6">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#f4c7d7]/70">Sou Mayra / Admin</p>
              <h2 className="mt-3 text-2xl font-black uppercase italic">Gestão de contratos</h2>
              <p className="mt-3 text-sm leading-7 text-white/45">
                Entre com o login administrativo para revisar contratos, formulários, assinaturas, pagamentos e links privados.
              </p>
              <Button asChild variant="outline" className="mt-5 h-12 w-full rounded-2xl border-white/10 bg-white/5 font-black uppercase tracking-[0.14em] text-white hover:bg-white/10">
                <Link to="/admin/login">
                  Entrar como admin
                  <ArrowRight className="ml-2" size={16} />
                </Link>
              </Button>
            </section>
          </div>
        </motion.section>

        <footer className="mt-8 border-t border-white/10 pt-6">
          <LegalLinks
            className="flex flex-wrap gap-4"
            linkClassName="text-[9px] font-black uppercase tracking-[0.16em] text-white/28 transition hover:text-white/70"
          />
        </footer>
      </main>
    </div>
  );
};

export default ContractAccess;
