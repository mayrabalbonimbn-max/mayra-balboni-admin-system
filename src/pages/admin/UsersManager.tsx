import { useEffect, useState } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plus, Shield, KeyRound, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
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

type Role = "ADMIN" | "STAFF";

interface AdminUser {
  id: number;
  username: string;
  displayName: string | null;
  role: Role;
  createdAt: string;
}

const UsersManager = () => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const [isCreating, setIsCreating] = useState(false);
  const [draft, setDraft] = useState({ username: "", password: "", displayName: "", role: "STAFF" as Role });

  const [isResetting, setIsResetting] = useState(false);
  const [resetDraft, setResetDraft] = useState({ userId: 0, newPassword: "" });

  useEffect(() => {
    const fetchUsers = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/users");
        setUsers(res.data.users ?? []);
      } catch (error) {
        console.error("Error fetching users:", error);
        toast.error("Erro ao carregar usuários");
      } finally {
        setIsLoading(false);
      }
    };
    fetchUsers();
  }, [refreshKey]);

  const createUser = async () => {
    if (!draft.username.trim() || !draft.password) return;
    setIsCreating(true);
    try {
      const res = await api.post("/users", {
        username: draft.username.trim(),
        password: draft.password,
        displayName: draft.displayName.trim() || null,
        role: draft.role,
      });
      setUsers((prev) => [...prev, res.data.user]);
      setDraft({ username: "", password: "", displayName: "", role: "STAFF" });
      toast.success("Usuário criado");
    } catch (error) {
      console.error("Error creating user:", error);
      toast.error("Erro ao criar usuário");
    } finally {
      setIsCreating(false);
    }
  };

  const resetPassword = async () => {
    if (!resetDraft.userId || !resetDraft.newPassword) return;
    setIsResetting(true);
    try {
      await api.post(`/users/${resetDraft.userId}/reset-password`, { newPassword: resetDraft.newPassword });
      setResetDraft({ userId: 0, newPassword: "" });
      toast.success("Senha redefinida");
    } catch (error) {
      console.error("Error resetting password:", error);
      toast.error("Erro ao redefinir senha");
    } finally {
      setIsResetting(false);
    }
  };

  const deleteUser = async (id: number) => {
    try {
      await api.delete(`/users/${id}`);
      setUsers((prev) => prev.filter((u) => u.id !== id));
      toast.success("Usuário excluído");
    } catch (error) {
      console.error("Error deleting user:", error);
      toast.error("Erro ao excluir usuário");
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12 pb-32">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Usuários</h2>
          <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black">
            Acesso ao painel e permissões internas
          </p>
        </div>

        <div className="flex gap-3">
          <Dialog>
            <DialogTrigger asChild>
              <Button className="bg-white text-black hover:bg-white/90 h-12 rounded-2xl font-bold">
                <Plus size={18} className="mr-2" />
                Novo Usuário
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-[#0c0c0c] border border-white/10 text-white rounded-3xl max-w-xl">
              <DialogHeader>
                <DialogTitle>Criar Usuário</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <Input
                  value={draft.username}
                  onChange={(e) => setDraft((d) => ({ ...d, username: e.target.value }))}
                  placeholder="Username"
                  className="bg-white/5 border-white/5 h-12 rounded-2xl focus:border-white/20"
                />
                <Input
                  value={draft.displayName}
                  onChange={(e) => setDraft((d) => ({ ...d, displayName: e.target.value }))}
                  placeholder="Nome de exibição"
                  className="bg-white/5 border-white/5 h-12 rounded-2xl focus:border-white/20"
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    type="password"
                    value={draft.password}
                    onChange={(e) => setDraft((d) => ({ ...d, password: e.target.value }))}
                    placeholder="Senha"
                    className="bg-white/5 border-white/5 h-12 rounded-2xl focus:border-white/20"
                  />
                  <Select value={draft.role} onValueChange={(v: any) => setDraft((d) => ({ ...d, role: v }))}>
                    <SelectTrigger className="h-12 rounded-2xl bg-white/5 border-white/5 focus:border-white/20">
                      <SelectValue placeholder="Role" />
                    </SelectTrigger>
                    <SelectContent className="bg-[#0c0c0c] border border-white/10 text-white rounded-2xl">
                      <SelectItem value="STAFF">Staff</SelectItem>
                      <SelectItem value="ADMIN">Admin</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <Button
                    onClick={createUser}
                    disabled={isCreating || !draft.username.trim() || !draft.password}
                    className="bg-white text-black hover:bg-white/90 h-12 rounded-2xl font-bold"
                  >
                    {isCreating ? <Loader2 className="animate-spin" size={18} /> : "Salvar"}
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>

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
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Usuário</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Role</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Criado</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id} className="border-white/5">
                  <TableCell className="py-5">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/5 flex items-center justify-center text-white/30">
                        <Shield size={16} />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-white">{u.displayName || u.username}</p>
                        <p className="text-[10px] text-white/30 uppercase tracking-widest font-black">{u.username}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-white/60 text-xs font-bold uppercase tracking-widest">{u.role}</TableCell>
                  <TableCell className="text-white/40 text-xs font-bold uppercase tracking-widest">
                    {new Date(u.createdAt).toLocaleDateString("pt-BR")}
                  </TableCell>
                  <TableCell className="text-right">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button
                          variant="ghost"
                          className="h-9 rounded-xl text-white/50 hover:text-white hover:bg-white/5"
                          onClick={() => setResetDraft({ userId: u.id, newPassword: "" })}
                        >
                          <KeyRound size={16} className="mr-2" />
                          Senha
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-[#0c0c0c] border border-white/10 text-white rounded-3xl max-w-lg">
                        <DialogHeader>
                          <DialogTitle>Redefinir Senha · {u.username}</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4">
                          <Input
                            type="password"
                            value={resetDraft.newPassword}
                            onChange={(e) => setResetDraft((d) => ({ ...d, newPassword: e.target.value }))}
                            placeholder="Nova senha"
                            className="bg-white/5 border-white/5 h-12 rounded-2xl focus:border-white/20"
                          />
                          <div className="flex justify-end">
                            <Button
                              onClick={resetPassword}
                              disabled={isResetting || !resetDraft.newPassword}
                              className="bg-white text-black hover:bg-white/90 h-12 rounded-2xl font-bold"
                            >
                              {isResetting ? <Loader2 className="animate-spin" size={18} /> : "Salvar"}
                            </Button>
                          </div>
                        </div>
                      </DialogContent>
                    </Dialog>

                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 rounded-xl text-white/30 hover:text-red-400 hover:bg-red-400/5"
                        >
                          <Trash2 size={16} />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="bg-[#0c0c0c] border border-white/10 text-white rounded-2xl">
                        <AlertDialogHeader>
                          <AlertDialogTitle>Excluir usuário?</AlertDialogTitle>
                          <AlertDialogDescription className="text-white/40">
                            Essa ação não pode ser desfeita.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel className="bg-transparent border-white/5">Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={() => deleteUser(u.id)} className="bg-red-600 hover:bg-red-700">
                            Excluir
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </TableCell>
                </TableRow>
              ))}
              {users.length === 0 ? (
                <TableRow className="border-white/5">
                  <TableCell colSpan={4} className="py-16 text-center text-white/30 text-sm italic">
                    Nenhum usuário encontrado.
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

export default UsersManager;
