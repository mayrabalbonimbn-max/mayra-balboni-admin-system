import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { Lock, User } from "lucide-react";

const loginSchema = z.object({
  username: z.string().min(1, "O usuário é obrigatório"),
  password: z.string().min(1, "A senha é obrigatória"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const AdminLogin = () => {
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const requestedPath = (location.state as { from?: unknown } | null)?.from;
  const redirectPath = typeof requestedPath === "string" && requestedPath.startsWith("/")
    ? requestedPath
    : "/admin";
  const isContractsHost = typeof window !== "undefined" && window.location.hostname === "contrato.mayrabalboni.com.br";
  const isGalleriesHost = typeof window !== "undefined" && window.location.hostname === "galeria.mayrabalboni.com.br";

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setIsLoading(true);
    try {
      const response = await api.post("/auth/login", values);
      localStorage.setItem("token", response.data.token);
      toast.success("Login realizado com sucesso!");
      navigate(redirectPath, { replace: true });
    } catch (error: any) {
      console.error("Login error:", error);
      toast.error(error.response?.data?.message || "Ocorreu um erro ao fazer login");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#020202] text-white overflow-hidden relative font-sans">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#f4c7d7]/20 to-transparent" />

      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
        className="w-full max-w-md z-10 px-6"
      >
        <div className="text-center mb-10">
          <h1 className="text-3xl font-bold tracking-[0.2em] uppercase mb-2">
            Mayra Balboni
          </h1>
          <p className="text-white/30 text-xs tracking-[0.3em] uppercase font-medium">
            {isContractsHost ? "Área de Contratos" : isGalleriesHost ? "Área de Galerias" : "Painel de Controle"}
          </p>
        </div>

        <div className="bg-white/[0.03] backdrop-blur-2xl border border-white/5 p-8 rounded-2xl shadow-2xl">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormField
                control={form.control}
                name="username"
                render={({ field }) => (
                  <FormItem className="space-y-2">
                    <FormLabel className="text-white/40 text-[10px] uppercase tracking-wider font-bold ml-1">Usuário</FormLabel>
                    <FormControl>
                      <div className="relative group">
                        <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20 group-focus-within:text-white/60 transition-colors" />
                        <Input 
                          placeholder="Digite seu usuário" 
                          {...field} 
                          className="bg-white/5 border-white/10 h-12 pl-12 focus:border-white/20 focus:bg-white/[0.08] transition-all rounded-xl"
                        />
                      </div>
                    </FormControl>
                    <FormMessage className="text-red-400 text-[10px]" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem className="space-y-2">
                    <FormLabel className="text-white/40 text-[10px] uppercase tracking-wider font-bold ml-1">Senha</FormLabel>
                    <FormControl>
                      <div className="relative group">
                        <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20 group-focus-within:text-white/60 transition-colors" />
                        <Input 
                          type="password" 
                          placeholder="••••••••" 
                          {...field} 
                          className="bg-white/5 border-white/10 h-12 pl-12 focus:border-white/20 focus:bg-white/[0.08] transition-all rounded-xl"
                        />
                      </div>
                    </FormControl>
                    <FormMessage className="text-red-400 text-[10px]" />
                  </FormItem>
                )}
              />
              <Button 
                type="submit" 
                className="w-full h-12 bg-white text-black hover:bg-white/90 font-bold uppercase tracking-widest text-xs transition-all duration-300 rounded-xl" 
                disabled={isLoading}
              >
                {isLoading ? "Validando..." : isContractsHost ? "Acessar Contratos" : isGalleriesHost ? "Acessar Galerias" : "Acessar Sistema"}
              </Button>
            </form>
          </Form>
        </div>

        <p className="text-center mt-8 text-white/10 text-[9px] uppercase tracking-[0.2em]">
          Acesso restrito &copy; {new Date().getFullYear()} MAYRA BALBONI
        </p>
      </motion.div>
    </div>
  );
};

export default AdminLogin;
