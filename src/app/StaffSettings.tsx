"use client";
import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Users, ShieldCheck } from "lucide-react";
type Person = { id: string; name: string; access: string[]; enabled: boolean };
type Team = {
  people: Person[];
  events: { actor: string; subject: string; action: string; created: string }[];
};
type Props = {
  admin: boolean;
  clients: { name: string; gstin: string }[];
  send: (body: object) => Promise<Response>;
};
export function StaffSettings({ admin, clients, send }: Props) {
  const [team, setTeam] = useState<Team>();
  const [selected, setSelected] = useState<Person>();
  const [secret, setSecret] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, reload] = useState(0);
  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    fetch("/api/workspace?team=1", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const body = await res.json();
        if (body.login) {
          location.reload();
          return;
        }
        setTeam(body);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setMessage("Unable to load staff. Refresh to try again.");
      });
    return () => controller.abort();
  }, [admin, version]);
  async function submit(body: { action: string; [key: string]: unknown }) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setSecret("");
    try {
      const result = await (await send(body)).json();
      if (body.action === "password") {
        const channel = new BroadcastChannel("folio-staff");
        channel.postMessage("changed");
        channel.close();
        location.reload();
        return;
      }
      setMessage(
        result.password
          ? "Share this password privately. It appears only once."
          : "Access updated. Prior sessions have ended.",
      );
      setSecret(result.password || "");
      setSelected(undefined);
      reload((v) => v + 1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }
  function member(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void submit({
      action: "member",
      create: !selected,
      id: data.get("id"),
      name: data.get("name"),
      access: data.getAll("access"),
    });
  }
  return (
    <div className="settings">
      <section className="panel stack">
        <h2>
          <KeyRound /> Change your password
        </h2>
        <p>
          Use at least 14 characters. Changing your password signs you out on
          every device.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            if (data.get("password") !== data.get("repeat")) {
              setMessage("The new passwords differ.");
              return;
            }
            void submit({
              action: "password",
              current: data.get("current"),
              password: data.get("password"),
            });
          }}
        >
          <label>
            Current password
            <input
              type="password"
              name="current"
              autoComplete="current-password"
              required
            />
          </label>
          <label>
            New password
            <input
              type="password"
              name="password"
              minLength={14}
              maxLength={256}
              autoComplete="new-password"
              required
            />
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              name="repeat"
              minLength={14}
              autoComplete="new-password"
              required
            />
          </label>
          <button disabled={busy}>Change password</button>
        </form>
      </section>
      {message && (
        <div role="status" className="panel stack feedback">
          <strong>{message}</strong>
          {secret && (
            <>
              <code>{secret}</code>
              <button
                onClick={() => {
                  setSecret("");
                  setMessage("");
                }}
              >
                Hide password
              </button>
            </>
          )}
        </div>
      )}
      {admin && (
        <>
          <section className="panel stack">
            <h2>
              <Users /> {selected ? "Edit assignments" : "Add a staff member"}
            </h2>
            <p>
              Choose the companies this person can open. Only administrators can
              manage the team.
            </p>
            {clients.length ? (
              <form key={selected?.id || version} onSubmit={member}>
                <label>
                  Username
                  <input
                    name="id"
                    required
                    readOnly={!!selected}
                    defaultValue={selected?.id}
                    pattern="[a-z][a-z0-9_\-]{1,30}"
                    title="2–31 lowercase letters, digits, underscores or hyphens. Start with a letter."
                  />
                </label>
                <label>
                  Display name
                  <input
                    name="name"
                    required
                    maxLength={80}
                    defaultValue={selected?.name}
                  />
                </label>
                <fieldset>
                  <legend>Client access</legend>
                  {clients.map((c) => (
                    <label key={c.gstin} className="grant">
                      <input
                        type="checkbox"
                        name="access"
                        value={c.gstin}
                        defaultChecked={selected?.access.includes(c.gstin)}
                      />
                      {c.name} · {c.gstin}
                    </label>
                  ))}
                </fieldset>
                <div className="actions">
                  <button className="primary" disabled={busy}>
                    {selected ? "Save assignments" : "Create staff account"}
                  </button>
                  {selected && (
                    <button
                      type="button"
                      onClick={() => setSelected(undefined)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <p>Add your first client before creating staff accounts.</p>
            )}
          </section>
          <section className="panel stack">
            <h2>
              <ShieldCheck /> Team access
            </h2>
            {team?.people.map((p) => (
              <div className="member" key={p.id}>
                <div>
                  <strong>
                    {p.name} · {p.id}
                  </strong>
                  <p>
                    {p.access.includes("*")
                      ? "Administrator · all clients"
                      : (p.enabled ? "Active" : "Suspended") +
                        " · " +
                        p.access.length +
                        " assigned"}
                  </p>
                </div>
                {!p.access.includes("*") && (
                  <div className="actions">
                    <button
                      disabled={busy}
                      onClick={() => {
                        setSelected(p);
                        document
                          .querySelector(".settings input[name=id]")
                          ?.scrollIntoView({ block: "center" });
                      }}
                    >
                      Edit
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Reset " +
                              p.id +
                              "’s password and sign out all sessions?",
                          )
                        )
                          void submit({ action: "reset", id: p.id });
                      }}
                    >
                      Reset password
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Change access for " +
                              p.id +
                              " and end their sessions?",
                          )
                        )
                          void submit({
                            action: "enabled",
                            id: p.id,
                            enabled: !p.enabled,
                          });
                      }}
                    >
                      {p.enabled ? "Suspend" : "Restore"}
                    </button>
                  </div>
                )}
              </div>
            ))}
            {team?.events.length ? (
              <>
                <h3>Recent access changes</h3>
                {team.events.map((e, i) => (
                  <p key={i}>
                    {new Date(e.created).toLocaleString()} · {e.actor} →{" "}
                    {e.subject} · {e.action}
                  </p>
                ))}
              </>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
