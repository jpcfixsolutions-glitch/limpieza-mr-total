import {Input, Form} from './FormControls.jsx';
import { useState } from "react";
import { Lock, User } from "lucide-react";
import { toast } from "sonner";
import api from "../../services/api.js";
import logo from "../../img/Logotipo Mister Total con Aro Azul.png";

export function LoginView({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await api.post("/auth/login", { email: username, password });
      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      toast.success(`Bienvenido ${data.user.name}`);
      onLogin(data.user);
    } catch (err) {
      toast.error(err.response?.data?.message || "Credenciales incorrectas");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center bg-background w-full min-h-screen">
      <div className="bg-surface p-8 rounded-2xl w-full max-w-md border border-foreground/15 shadow-2xl">
        <div className="flex flex-col items-center mb-8">
          <img
            src={logo}
            alt="Mr.Total"
            className="w-64 h-36 object-contain mb-2"
          />
          <h1 className="text-foreground text-2xl font-black text-center">Mr.Total</h1>
          <p className="text-primary font-medium mt-2">Iniciar Sesión</p>
        </div>

        <Form onSubmit={handleLogin} className="space-y-6">
          <div>
            <label className="text-foreground/80 font-bold text-sm mb-2 block">Usuario</label>
            <div className="relative">
              <User className="absolute left-4 top-1/2 -translate-y-1/2 text-foreground/60" size={20} />
              <Input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                className="w-full bg-background text-foreground placeholder-foreground/50 rounded-xl pl-12 pr-4 py-4 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all shadow-inner font-bold"
                placeholder="usuario@empresa.com"
                required
              />
            </div>
          </div>

          <div>
            <label className="text-foreground/80 font-bold text-sm mb-2 block">Contraseña</label>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-foreground/60" size={20} />
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-background text-foreground placeholder-foreground/50 rounded-xl pl-12 pr-4 py-4 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all shadow-inner font-bold"
                placeholder="••••••••"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-secondary hover:brightness-125 disabled:bg-surface disabled:text-foreground/50 text-foreground py-4 rounded-xl font-black transition-all mt-4 shadow-md shadow-secondary/20"
          >
            {loading ? "Ingresando..." : "Ingresar"}
          </button>
        </Form>

        <div className="mt-8 pt-6 border-t border-foreground/15">
          <p className="text-foreground/60 font-medium text-sm text-center mb-4">Acceso rápido:</p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => { setUsername("admin"); setPassword("mrtotal333"); }}
              className="flex-1 bg-background hover:bg-primary/10 text-foreground font-bold py-2 rounded-lg text-sm transition-colors border border-foreground/15 shadow-sm"
            >
              Llenar Admin
            </button>
            <button
              type="button"
              onClick={() => { setUsername("cajero"); setPassword("caja123"); }}
              className="flex-1 bg-background hover:bg-primary/10 text-foreground font-bold py-2 rounded-lg text-sm transition-colors border border-foreground/15 shadow-sm"
            >
              Llenar Cajero
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
