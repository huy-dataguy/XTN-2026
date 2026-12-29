import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { api, session } from "../shared/api";
import type { User } from "../shared/types";
import { Field, MutationStatus } from "../shared/ui";
const DEMO_LOGIN = import.meta.env.VITE_DEMO_LOGIN === "true";
const DEMO_PASSWORD = "XtnShowcase2026!";
const DEMO_ACCOUNTS = [
  { label: "Quản trị", username: "demo-admin" },
  { label: "Thành viên", username: "demo-member" },
];
export default function Login({ onLogin }: { onLogin: () => void }) {
  const [username, setUsername] = useState(""),
    [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: (credentials?: { username: string; password: string }) =>
      api<{ token: string; user: User }>(
        "/auth/login",
        "POST",
        credentials ?? { username, password },
      ),
    onSuccess: (data) => {
      session.set(data.token);
      onLogin();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    mutation.mutate();
  };
  const demoLogin = (demoUsername: string) => {
    setUsername(demoUsername);
    setPassword(DEMO_PASSWORD);
    mutation.mutate({ username: demoUsername, password: DEMO_PASSWORD });
  };
  return (
      <div className="login">
      <div className="login-story">
        <div className="brand">
          Chiến dịch Xuân Tình Nguyện<span></span>
        </div>
        <img className="login-logo" src="/logoclb.png" alt="Logo" />
          <h1>
            Góp sức nhỏ,
            <br />
            lan tỏa yêu thương.
          </h1>
          <p>
            Quản lý hoạt động kinh doanh gây quỹ, theo dõi đơn hàng và cập nhật kết quả đóng góp một cách thuận tiện.
          </p>
        </div>
        <form className="panel login-form" onSubmit={submit}>
        <BadgeTitle />
        <h2>Chào bạn trở lại</h2>
        <p className="muted">Đăng nhập bằng tài khoản được cấp.</p>
        {DEMO_LOGIN && (
          <div className="demo-login">
            <strong>Tài khoản demo</strong>
            <p className="muted">
              Bấm để đăng nhập ngay hoặc dùng tay: mật khẩu{" "}
              <code>{DEMO_PASSWORD}</code>
            </p>
            {DEMO_ACCOUNTS.map((account) => (
              <div className="demo-login-row" key={account.username}>
                <span>
                  {account.label} · <code>{account.username}</code>
                </span>
                <button
                  type="button"
                  className="btn sm"
                  disabled={mutation.isPending}
                  onClick={() => demoLogin(account.username)}
                >
                  Đăng nhập
                </button>
              </div>
            ))}
          </div>
        )}
        <Field label="Tên đăng nhập">
          <input
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </Field>
        <Field label="Mật khẩu">
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <button className="primary" disabled={mutation.isPending}>
          Đăng nhập
        </button>
        <MutationStatus pending={mutation.isPending} error={mutation.error} />
      </form>
    </div>
  );
}
function BadgeTitle() {
  return <span className="eyebrow">CỔNG THÀNH VIÊN</span>;
}
