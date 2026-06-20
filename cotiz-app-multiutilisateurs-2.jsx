import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Plus, Users, Calendar, Bell, TrendingUp, ChevronLeft, Check,
  Clock, AlertCircle, X, Wallet, Star, MessageCircle, FileText,
  RefreshCw, ArrowRight, Sparkles, Copy, LogIn, Share2
} from "lucide-react";

// ---------- Helpers ----------
const fmtFCFA = (n) =>
  new Intl.NumberFormat("fr-FR").format(Math.round(n)) + " FCFA";

const uid = () => Math.random().toString(36).slice(2, 10);
const todayISO = () => new Date().toISOString().slice(0, 10);

const genCode = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
};

const addPeriod = (dateStr, freq) => {
  const d = new Date(dateStr);
  if (freq === "weekly") d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
};

const COLORS = {
  bg: "#FBF6EE", ink: "#231F20", clay: "#C8542C", clayDark: "#9C3D1E",
  indigo: "#2E3A59", gold: "#E8A93B", leaf: "#3F6B4A", line: "#E3D9C6", card: "#FFFFFF",
};
const AVATAR_BG = ["#C8542C", "#2E3A59", "#E8A93B", "#3F6B4A", "#9C3D1E", "#6B5B95"];
const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

const buildCycle = (group, round) => {
  const dueDate = round === 0 ? group.startDate : addPeriod(group.cycles[round - 1]?.dueDate || group.startDate, group.freq);
  const recipientId = group.mode === "rotation" ? group.rotationOrder[round % (group.rotationOrder.length || 1)] : null;
  const payments = {};
  group.members.forEach((m) => (payments[m.id] = "pending"));
  return { round, dueDate, recipientId, payments };
};

const ensureCurrentCycle = (g) => {
  const newCycles = [...g.cycles];
  while (newCycles.length <= g.currentRound) {
    newCycles.push(buildCycle({ ...g, cycles: newCycles }, newCycles.length));
  }
  return { ...g, cycles: newCycles };
};

// ---------- Storage layer ----------
// Shared:  "group:<CODE>"      -> the group object (visible to everyone with the code)
// Personal: "myGroups"         -> [{code, memberId}] groups this device has joined
// Personal: "myProfile"        -> {name, phone}

const PROFILE_KEY = "myProfile";
const MY_GROUPS_KEY = "myGroups";

async function loadProfile() {
  try {
    const r = await window.storage.get(PROFILE_KEY, false);
    return r ? JSON.parse(r.value) : null;
  } catch { return null; }
}
async function saveProfile(p) {
  await window.storage.set(PROFILE_KEY, JSON.stringify(p), false);
}
async function loadMyGroups() {
  try {
    const r = await window.storage.get(MY_GROUPS_KEY, false);
    return r ? JSON.parse(r.value) : [];
  } catch { return []; }
}
async function saveMyGroups(list) {
  await window.storage.set(MY_GROUPS_KEY, JSON.stringify(list), false);
}
async function loadGroup(code) {
  try {
    const r = await window.storage.get(`group:${code}`, true);
    return r ? JSON.parse(r.value) : null;
  } catch { return null; }
}
async function saveGroup(code, group) {
  await window.storage.set(`group:${code}`, JSON.stringify(group), true);
}

// ============================================================
export default function CotizApp() {
  const [stage, setStage] = useState("loading"); // loading | onboarding | list | detail
  const [profile, setProfile] = useState(null);
  const [myGroupRefs, setMyGroupRefs] = useState([]); // [{code, memberId}]
  const [groupsCache, setGroupsCache] = useState({}); // code -> group
  const [activeCode, setActiveCode] = useState(null);
  const [view, setView] = useState("list");
  const [tab, setTab] = useState("cotisations");
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showJoinGroup, setShowJoinGroup] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [toast, setToast] = useState(null);
  const pollRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }, []);

  // ---- Init ----
  useEffect(() => {
    (async () => {
      const p = await loadProfile();
      const refs = await loadMyGroups();
      setMyGroupRefs(refs);
      if (refs.length) {
        const loaded = {};
        for (const ref of refs) {
          const g = await loadGroup(ref.code);
          if (g) loaded[ref.code] = g;
        }
        setGroupsCache(loaded);
      }
      if (p) {
        setProfile(p);
        setStage("list");
      } else {
        setStage("onboarding");
      }
    })();
  }, []);

  // ---- Light polling for active group (simulate "real-time") ----
  useEffect(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (activeCode) {
      pollRef.current = setInterval(async () => {
        const g = await loadGroup(activeCode);
        if (g) setGroupsCache((prev) => ({ ...prev, [activeCode]: g }));
      }, 4000);
    }
    return () => clearInterval(pollRef.current);
  }, [activeCode]);

  const refreshActive = async (code) => {
    const g = await loadGroup(code);
    if (g) setGroupsCache((prev) => ({ ...prev, [code]: g }));
    return g;
  };

  const mutateGroup = async (code, fn) => {
    let g = groupsCache[code];
    if (!g) g = await loadGroup(code);
    if (!g) return;
    const updated = fn(structuredClone(g));
    setGroupsCache((prev) => ({ ...prev, [code]: updated }));
    await saveGroup(code, updated);
  };

  const active = activeCode ? groupsCache[activeCode] : null;
  const myRef = activeCode ? myGroupRefs.find((r) => r.code === activeCode) : null;

  if (stage === "loading") {
    return (
      <div style={fullCenter()}>
        <RefreshCw className="animate-spin" color={COLORS.clay} size={28} />
      </div>
    );
  }

  // ===================== ONBOARDING =====================
  if (stage === "onboarding") {
    return <Onboarding onDone={async (p) => {
      await saveProfile(p);
      setProfile(p);
      setStage("list");
    }} />;
  }

  // ---------- Actions ----------
  const createGroup = async (payload) => {
    const code = genCode();
    const me = { id: uid(), name: profile.name, phone: profile.phone, trust: 5, color: AVATAR_BG[0] };
    const g = {
      code, name: payload.name, mode: payload.mode, amount: Number(payload.amount),
      freq: payload.freq, startDate: todayISO(), members: [me],
      rotationOrder: [me.id], currentRound: 0, cycles: [], messages: [], penaltyRate: 10,
      ownerId: me.id,
    };
    const fixed = ensureCurrentCycle(g);
    await saveGroup(code, fixed);
    const refs = [...myGroupRefs, { code, memberId: me.id }];
    setMyGroupRefs(refs);
    await saveMyGroups(refs);
    setGroupsCache((prev) => ({ ...prev, [code]: fixed }));
    setActiveCode(code);
    setView("detail");
    setShowNewGroup(false);
    showToast("Groupe créé 🎉 Partage le code pour inviter les membres");
  };

  const joinGroup = async (code) => {
    const upper = code.trim().toUpperCase();
    const g = await loadGroup(upper);
    if (!g) {
      showToast("Code introuvable 🤔 Vérifie avec la personne qui a créé le groupe");
      return;
    }
    let memberId;
    const already = g.members.find((m) => m.phone === profile.phone);
    if (already) {
      memberId = already.id;
    } else {
      memberId = uid();
      g.members.push({ id: memberId, name: profile.name, phone: profile.phone, trust: 5, color: AVATAR_BG[g.members.length % AVATAR_BG.length] });
      g.rotationOrder.push(memberId);
      g.cycles.forEach((c) => (c.payments[memberId] = "pending"));
      await saveGroup(upper, g);
    }
    const refs = [...myGroupRefs.filter((r) => r.code !== upper), { code: upper, memberId }];
    setMyGroupRefs(refs);
    await saveMyGroups(refs);
    setGroupsCache((prev) => ({ ...prev, [upper]: g }));
    setActiveCode(upper);
    setView("detail");
    setShowJoinGroup(false);
    showToast(`Tu as rejoint "${g.name}" ✅`);
  };

  const addMember = async (code, name, phone) => {
    await mutateGroup(code, (g) => {
      const m = { id: uid(), name, phone, trust: 5, color: AVATAR_BG[g.members.length % AVATAR_BG.length] };
      g.members.push(m);
      g.rotationOrder.push(m.id);
      g.cycles.forEach((c) => (c.payments[m.id] = "pending"));
      return g;
    });
    showToast("Membre ajouté (il pourra rejoindre avec le code)");
  };

  const togglePayment = async (code, round, memberId) => {
    await mutateGroup(code, (g) => {
      const cycle = g.cycles[round];
      const order = ["pending", "paid", "late"];
      cycle.payments[memberId] = order[(order.indexOf(cycle.payments[memberId]) + 1) % order.length];
      return g;
    });
  };

  const closeRoundAndAdvance = async (code) => {
    await mutateGroup(code, (g) => {
      g.currentRound += 1;
      return ensureCurrentCycle(g);
    });
    showToast("Tour clôturé 🔄");
  };

  const sendMessage = async (code, text) => {
    await mutateGroup(code, (g) => {
      g.messages.push({ id: uid(), author: profile.name, text, time: new Date().toTimeString().slice(0, 5) });
      return g;
    });
  };

  const groupStats = (g) => {
    const cycle = g.cycles[g.currentRound] || buildCycle(g, g.currentRound);
    const paidCount = Object.values(cycle.payments).filter((s) => s === "paid").length;
    const total = g.members.length;
    const totalCollected = g.cycles.reduce((sum, c) => sum + Object.values(c.payments).filter((s) => s === "paid").length * g.amount, 0);
    return { cycle, paidCount, total, totalCollected };
  };

  // ===================== LIST =====================
  if (view === "list" || !active) {
    const allGroups = myGroupRefs.map((r) => groupsCache[r.code]).filter(Boolean);
    return (
      <div style={{ minHeight: "100vh", background: COLORS.bg, fontFamily: "'Inter', ui-sans-serif, sans-serif", color: COLORS.ink, paddingBottom: 40 }}>
        <TopHeader profile={profile} />
        <div style={{ padding: "0 20px", maxWidth: 480, margin: "0 auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "20px 0 14px" }}>
            <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 26, fontWeight: 600, margin: 0 }}>Mes tontines</h1>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setShowJoinGroup(true)} style={pillBtn("#fff", COLORS.indigo, COLORS.indigo)}>
                <LogIn size={15} /> Rejoindre
              </button>
              <button onClick={() => setShowNewGroup(true)} style={pillBtn(COLORS.clay)}>
                <Plus size={16} /> Créer
              </button>
            </div>
          </div>

          {allGroups.length === 0 && <EmptyState onCreate={() => setShowNewGroup(true)} onJoin={() => setShowJoinGroup(true)} />}

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {allGroups.map((g) => {
              const { paidCount, total } = groupStats(g);
              const pct = total ? Math.round((paidCount / total) * 100) : 0;
              return (
                <button key={g.code} onClick={async () => { setActiveCode(g.code); await refreshActive(g.code); setView("detail"); setTab("cotisations"); }}
                  style={{ textAlign: "left", background: COLORS.card, border: `1px solid ${COLORS.line}`, borderRadius: 18, padding: 18, cursor: "pointer", position: "relative", overflow: "hidden" }}>
                  <div style={{ position: "absolute", top: 0, left: 0, width: 6, height: "100%", background: COLORS.clay }} />
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ fontFamily: "'Fraunces', serif", fontSize: 18, fontWeight: 600 }}>{g.name}</div>
                      <div style={{ fontSize: 13, color: "#8A8275", marginTop: 2 }}>
                        {g.members.length} membres · {fmtFCFA(g.amount)} / {g.freq === "weekly" ? "semaine" : "mois"} · code {g.code}
                      </div>
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: g.mode === "rotation" ? "#FBEFE7" : "#EAF1EC", color: g.mode === "rotation" ? COLORS.clayDark : COLORS.leaf }}>
                      {g.mode === "rotation" ? "Rotation" : "Épargne"}
                    </span>
                  </div>
                  <div style={{ marginTop: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#8A8275", marginBottom: 4 }}>
                      <span>Tour {g.currentRound + 1}</span><span>{paidCount}/{total} payé</span>
                    </div>
                    <div style={{ height: 6, background: COLORS.line, borderRadius: 999 }}>
                      <div style={{ height: "100%", width: `${pct}%`, background: COLORS.leaf, borderRadius: 999, transition: "width .3s" }} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        {showNewGroup && <NewGroupModal onClose={() => setShowNewGroup(false)} onCreate={createGroup} />}
        {showJoinGroup && <JoinGroupModal onClose={() => setShowJoinGroup(false)} onJoin={joinGroup} />}
        {toast && <Toast text={toast} />}
      </div>
    );
  }

  // ===================== DETAIL =====================
  const { cycle, paidCount, total, totalCollected } = groupStats(active);
  const recipient = active.members.find((m) => m.id === cycle.recipientId);

  return (
    <div style={{ minHeight: "100vh", background: COLORS.bg, fontFamily: "'Inter', ui-sans-serif, sans-serif", color: COLORS.ink, paddingBottom: 90 }}>
      <div style={{ background: COLORS.indigo, color: "#fff", padding: "18px 20px 22px" }}>
        <button onClick={() => setView("list")} style={{ background: "none", border: "none", color: "#fff", display: "flex", alignItems: "center", gap: 4, cursor: "pointer", padding: 0, opacity: 0.85, fontSize: 14 }}>
          <ChevronLeft size={18} /> Mes tontines
        </button>
        <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          <div>
            <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 24, margin: 0 }}>{active.name}</h1>
            <div style={{ fontSize: 13, opacity: 0.75, marginTop: 4 }}>{fmtFCFA(active.amount)} · {active.freq === "weekly" ? "Hebdo" : "Mensuel"} · {active.members.length} membres</div>
          </div>
          <Wallet size={26} opacity={0.6} />
        </div>
        <CodeShare code={active.code} onCopy={() => showToast("Code copié ✓")} />
      </div>

      <div style={{ maxWidth: 480, margin: "0 auto", padding: "0 16px" }}>
        <div style={{ display: "flex", gap: 6, margin: "16px 0", overflowX: "auto" }}>
          {[["cotisations", "Cotisations", Check], ["rotation", "Rotation", Calendar], ["stats", "Stats", TrendingUp], ["chat", "Discussion", MessageCircle], ["reglages", "Membres", Users]].map(([key, label, Icon]) => (
            <button key={key} onClick={() => setTab(key)} style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 999, border: `1px solid ${tab === key ? COLORS.clay : COLORS.line}`, background: tab === key ? COLORS.clay : "#fff", color: tab === key ? "#fff" : COLORS.ink, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        {tab === "cotisations" && (
          <CotisationsTab group={active} cycle={cycle} paidCount={paidCount} total={total} recipient={recipient}
            onToggle={(memberId) => togglePayment(active.code, active.currentRound, memberId)}
            onCloseRound={() => closeRoundAndAdvance(active.code)} />
        )}
        {tab === "rotation" && <RotationTab group={active} />}
        {tab === "stats" && <StatsTab group={active} totalCollected={totalCollected} />}
        {tab === "chat" && <ChatTab group={active} onSend={(t) => sendMessage(active.code, t)} myName={profile.name} />}
        {tab === "reglages" && <MembersTab group={active} onAddMember={() => setShowAddMember(true)} />}
      </div>

      {showAddMember && <AddMemberModal onClose={() => setShowAddMember(false)} onAdd={(n, p) => { addMember(active.code, n, p); setShowAddMember(false); }} />}
      {toast && <Toast text={toast} />}
    </div>
  );
}

// ---------- Onboarding ----------
function Onboarding({ onDone }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  return (
    <div style={{ minHeight: "100vh", background: COLORS.indigo, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "'Inter', ui-sans-serif, sans-serif" }}>
      <div style={{ background: "#fff", borderRadius: 22, padding: 28, width: "100%", maxWidth: 380 }}>
        <div style={{ width: 44, height: 44, borderRadius: 13, background: COLORS.clay, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
          <Sparkles size={22} color="#fff" />
        </div>
        <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 24, margin: "0 0 6px" }}>Bienvenue sur Cotiz</h1>
        <p style={{ fontSize: 13, color: "#8A8275", margin: "0 0 20px" }}>Dis-nous qui tu es pour rejoindre ou créer des tontines avec ton groupe.</p>
        <Field label="Ton nom"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex : Marie Michelle" style={inputStyle()} /></Field>
        <Field label="Ton numéro"><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+229 6X XX XX XX" style={inputStyle()} /></Field>
        <button disabled={!name.trim() || !phone.trim()} onClick={() => onDone({ name: name.trim(), phone: phone.trim() })}
          style={{ width: "100%", marginTop: 8, padding: "13px", borderRadius: 14, border: "none", background: name.trim() && phone.trim() ? COLORS.clay : "#D8D2C4", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
          Continuer
        </button>
      </div>
    </div>
  );
}

function TopHeader({ profile }) {
  return (
    <div style={{ padding: "22px 20px 6px", maxWidth: 480, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ width: 30, height: 30, borderRadius: 9, background: COLORS.clay, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Sparkles size={16} color="#fff" />
        </div>
        <span style={{ fontWeight: 700, letterSpacing: -0.3 }}>Cotiz</span>
      </div>
      {profile && (
        <div style={{ width: 30, height: 30, borderRadius: "50%", background: COLORS.indigo, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
          {initials(profile.name)}
        </div>
      )}
    </div>
  );
}

function CodeShare({ code, onCopy }) {
  const copy = () => {
    if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
    onCopy();
  };
  return (
    <button onClick={copy} style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 8, background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.25)", borderRadius: 12, padding: "8px 12px", color: "#fff", cursor: "pointer" }}>
      <Share2 size={14} />
      <span style={{ fontSize: 13 }}>Code du groupe : <strong style={{ letterSpacing: 1 }}>{code}</strong></span>
      <Copy size={13} style={{ marginLeft: "auto", opacity: 0.8 }} />
    </button>
  );
}

function EmptyState({ onCreate, onJoin }) {
  return (
    <div style={{ textAlign: "center", padding: "44px 20px", background: "#fff", borderRadius: 18, border: `1px dashed ${COLORS.line}` }}>
      <Users size={28} color={COLORS.clay} style={{ marginBottom: 10 }} />
      <div style={{ fontWeight: 600, marginBottom: 4 }}>Aucune tontine pour l'instant</div>
      <div style={{ fontSize: 13, color: "#8A8275", marginBottom: 16 }}>Crée un groupe ou rejoins-en un avec un code reçu d'un membre.</div>
      <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
        <button onClick={onJoin} style={pillBtn("#fff", COLORS.indigo, COLORS.indigo)}><LogIn size={15} /> Rejoindre</button>
        <button onClick={onCreate} style={pillBtn(COLORS.clay)}><Plus size={16} /> Créer</button>
      </div>
    </div>
  );
}

// ---------- Cotisations ----------
function CotisationsTab({ group, cycle, paidCount, total, recipient, onToggle, onCloseRound }) {
  const allSettled = group.members.every((m) => cycle.payments[m.id] !== "pending");
  const dueDate = new Date(cycle.dueDate).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
  const isLateToday = new Date(cycle.dueDate) < new Date(todayISO());
  return (
    <div>
      <div style={card()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 12, color: "#8A8275" }}>Échéance — Tour {group.currentRound + 1}</div>
            <div style={{ fontFamily: "'Fraunces', serif", fontSize: 20, fontWeight: 600 }}>{dueDate}</div>
          </div>
          {isLateToday ? <span style={badge("#FBE7E7", "#B23A3A")}><Clock size={12} /> En retard</span> : <span style={badge("#EAF1EC", COLORS.leaf)}><Bell size={12} /> À venir</span>}
        </div>
        {group.mode === "rotation" && recipient && (
          <div style={{ marginTop: 12, padding: 12, background: "#FBF6EE", borderRadius: 12, display: "flex", alignItems: "center", gap: 10 }}>
            <Avatar member={recipient} size={34} />
            <div style={{ fontSize: 13 }}><strong>{recipient.name}</strong> reçoit le pot ce tour-ci<div style={{ color: "#8A8275" }}>{fmtFCFA(group.amount * group.members.length)} attendus</div></div>
          </div>
        )}
      </div>
      <div style={{ margin: "16px 0 10px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontWeight: 600, fontSize: 14 }}>Cotisations ({paidCount}/{total})</span>
        <span style={{ fontSize: 12, color: "#8A8275" }}>Touchez pour changer le statut</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {group.members.map((m) => {
          const status = cycle.payments[m.id];
          const conf = { paid: { bg: "#EAF1EC", color: COLORS.leaf, icon: Check, label: "Payé" }, late: { bg: "#FBE7E7", color: "#B23A3A", icon: AlertCircle, label: "Retard" }, pending: { bg: "#FBF1DF", color: "#A6791C", icon: Clock, label: "En attente" } }[status];
          const Icon = conf.icon;
          return (
            <button key={m.id} onClick={() => onToggle(m.id)} style={{ display: "flex", alignItems: "center", gap: 12, background: "#fff", border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: "10px 12px", cursor: "pointer", textAlign: "left" }}>
              <Avatar member={m} size={36} />
              <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 14 }}>{m.name}</div><div style={{ fontSize: 12, color: "#8A8275" }}>{m.phone}</div></div>
              <span style={badge(conf.bg, conf.color)}><Icon size={12} /> {conf.label}</span>
            </button>
          );
        })}
      </div>
      <button disabled={!allSettled} onClick={onCloseRound} style={{ width: "100%", marginTop: 18, padding: "13px", borderRadius: 14, border: "none", background: allSettled ? COLORS.indigo : "#D8D2C4", color: "#fff", fontWeight: 700, cursor: allSettled ? "pointer" : "not-allowed", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
        Clôturer ce tour <ArrowRight size={16} />
      </button>
      {!allSettled && <div style={{ fontSize: 12, color: "#A89F8E", marginTop: 6, textAlign: "center" }}>Marque tous les membres comme payés ou en retard pour clôturer.</div>}
    </div>
  );
}

function RotationTab({ group }) {
  return (
    <div>
      <div style={card()}><div style={{ fontWeight: 600, marginBottom: 4 }}>Ordre de rotation</div><div style={{ fontSize: 12, color: "#8A8275" }}>Chaque tour, le pot complet revient à la personne suivante.</div></div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
        {group.rotationOrder.map((mid, idx) => {
          const m = group.members.find((x) => x.id === mid);
          if (!m) return null;
          const isCurrent = idx === group.currentRound % group.rotationOrder.length;
          return (
            <div key={mid} style={{ display: "flex", alignItems: "center", gap: 12, background: isCurrent ? "#FBEFE7" : "#fff", border: `1px solid ${isCurrent ? COLORS.clay : COLORS.line}`, borderRadius: 14, padding: "10px 12px" }}>
              <div style={{ width: 24, fontSize: 13, fontWeight: 700, color: isCurrent ? COLORS.clay : "#A89F8E" }}>{idx + 1}</div>
              <Avatar member={m} size={32} />
              <div style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>{m.name}</div>
              {isCurrent && <span style={badge("#FBEFE7", COLORS.clayDark)}>Tour actuel</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StatsTab({ group, totalCollected }) {
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <StatCard label="Total collecté" value={fmtFCFA(totalCollected)} color={COLORS.leaf} />
        <StatCard label="Tours effectués" value={group.cycles.length} color={COLORS.clay} />
        <StatCard label="Montant / tour" value={fmtFCFA(group.amount * group.members.length)} color={COLORS.indigo} />
        <StatCard label="Membres" value={group.members.length} color={COLORS.gold} />
      </div>
      <div style={{ ...card(), marginTop: 12 }}>
        <div style={{ fontWeight: 600, marginBottom: 10 }}>Confiance des membres</div>
        {group.members.map((m) => (
          <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <Avatar member={m} size={28} /><div style={{ flex: 1, fontSize: 13 }}>{m.name}</div>
            <div style={{ display: "flex", gap: 2 }}>{Array.from({ length: 5 }).map((_, i) => <Star key={i} size={13} fill={i < m.trust ? COLORS.gold : "none"} color={COLORS.gold} />)}</div>
          </div>
        ))}
      </div>
      <button style={{ ...pillBtn(COLORS.indigo), width: "100%", justifyContent: "center", marginTop: 12 }}><FileText size={15} /> Exporter le bilan (PDF)</button>
    </div>
  );
}

function StatCard({ label, value, color }) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: 14 }}>
      <div style={{ fontSize: 11, color: "#8A8275" }}>{label}</div>
      <div style={{ fontFamily: "'Fraunces', serif", fontSize: 19, fontWeight: 600, color, marginTop: 2 }}>{value}</div>
    </div>
  );
}

function ChatTab({ group, onSend, myName }) {
  const [text, setText] = useState("");
  return (
    <div style={{ display: "flex", flexDirection: "column", height: 420 }}>
      <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, paddingBottom: 8 }}>
        {group.messages.length === 0 && <div style={{ textAlign: "center", color: "#A89F8E", fontSize: 13, marginTop: 30 }}>Aucun message. Lance la discussion !</div>}
        {group.messages.map((msg) => (
          <div key={msg.id} style={{ alignSelf: msg.author === myName ? "flex-end" : "flex-start", background: msg.author === myName ? COLORS.clay : "#fff", color: msg.author === myName ? "#fff" : COLORS.ink, border: msg.author === myName ? "none" : `1px solid ${COLORS.line}`, borderRadius: 14, padding: "8px 12px", maxWidth: "78%", fontSize: 13 }}>
            {msg.author !== myName && <div style={{ fontWeight: 700, fontSize: 11, marginBottom: 2 }}>{msg.author}</div>}
            {msg.text}
            <div style={{ fontSize: 10, opacity: 0.6, marginTop: 3, textAlign: "right" }}>{msg.time}</div>
          </div>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; onSend(text.trim()); setText(""); }} style={{ display: "flex", gap: 8 }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Écrire un message…" style={inputStyle()} />
        <button type="submit" style={{ background: COLORS.indigo, border: "none", borderRadius: 12, padding: "0 16px", color: "#fff" }}><ArrowRight size={16} /></button>
      </form>
    </div>
  );
}

function MembersTab({ group, onAddMember }) {
  return (
    <div>
      <button onClick={onAddMember} style={{ ...pillBtn(COLORS.clay), width: "100%", justifyContent: "center", marginBottom: 8 }}><Plus size={16} /> Ajouter un membre manuellement</button>
      <div style={{ fontSize: 12, color: "#8A8275", textAlign: "center", marginBottom: 12 }}>Ou partage simplement le code du groupe — ils rejoignent eux-mêmes.</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {group.members.map((m) => (
          <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 12, background: "#fff", border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: "10px 12px" }}>
            <Avatar member={m} size={36} />
            <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 14 }}>{m.name}</div><div style={{ fontSize: 12, color: "#8A8275" }}>{m.phone}</div></div>
            <div style={{ display: "flex", gap: 1 }}>{Array.from({ length: 5 }).map((_, i) => <Star key={i} size={11} fill={i < m.trust ? COLORS.gold : "none"} color={COLORS.gold} />)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Avatar({ member, size }) {
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: member.color, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: size * 0.38, fontWeight: 700, flexShrink: 0 }}>
      {initials(member.name)}
    </div>
  );
}

function NewGroupModal({ onClose, onCreate }) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState("rotation");
  const [amount, setAmount] = useState("5000");
  const [freq, setFreq] = useState("weekly");
  return (
    <Modal onClose={onClose} title="Nouvelle tontine">
      <Field label="Nom du groupe"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex : Tontine des copines" style={inputStyle()} /></Field>
      <Field label="Type"><div style={{ display: "flex", gap: 8 }}><SegBtn active={mode === "rotation"} onClick={() => setMode("rotation")}>Rotation</SegBtn><SegBtn active={mode === "savings"} onClick={() => setMode("savings")}>Épargne</SegBtn></div></Field>
      <Field label="Montant par membre"><input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} style={inputStyle()} /></Field>
      <Field label="Fréquence"><div style={{ display: "flex", gap: 8 }}><SegBtn active={freq === "weekly"} onClick={() => setFreq("weekly")}>Hebdomadaire</SegBtn><SegBtn active={freq === "monthly"} onClick={() => setFreq("monthly")}>Mensuelle</SegBtn></div></Field>
      <button disabled={!name.trim() || !amount} onClick={() => onCreate({ name: name.trim(), mode, amount, freq })} style={{ width: "100%", marginTop: 6, padding: "13px", borderRadius: 14, border: "none", background: name.trim() && amount ? COLORS.clay : "#D8D2C4", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
        Créer le groupe
      </button>
    </Modal>
  );
}

function JoinGroupModal({ onClose, onJoin }) {
  const [code, setCode] = useState("");
  return (
    <Modal onClose={onClose} title="Rejoindre une tontine">
      <Field label="Code du groupe">
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Ex : T4K2P" style={{ ...inputStyle(), letterSpacing: 2, fontWeight: 700 }} />
      </Field>
      <div style={{ fontSize: 12, color: "#8A8275", marginBottom: 14 }}>Demande ce code à la personne qui a créé la tontine.</div>
      <button disabled={!code.trim()} onClick={() => onJoin(code)} style={{ width: "100%", padding: "13px", borderRadius: 14, border: "none", background: code.trim() ? COLORS.indigo : "#D8D2C4", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
        Rejoindre
      </button>
    </Modal>
  );
}

function AddMemberModal({ onClose, onAdd }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  return (
    <Modal onClose={onClose} title="Ajouter un membre">
      <Field label="Nom complet"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex : Chantal Houngbo" style={inputStyle()} /></Field>
      <Field label="Numéro de téléphone"><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+229 6X XX XX XX" style={inputStyle()} /></Field>
      <button disabled={!name.trim() || !phone.trim()} onClick={() => onAdd(name.trim(), phone.trim())} style={{ width: "100%", marginTop: 6, padding: "13px", borderRadius: 14, border: "none", background: name.trim() && phone.trim() ? COLORS.clay : "#D8D2C4", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
        Ajouter
      </button>
    </Modal>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(35,31,32,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 50 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: COLORS.bg, width: "100%", maxWidth: 480, borderRadius: "22px 22px 0 0", padding: "20px 20px 28px", animation: "slideUp .25s ease" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontFamily: "'Fraunces', serif", fontSize: 19, margin: 0 }}>{title}</h2>
          <button onClick={onClose} style={{ background: "#fff", border: `1px solid ${COLORS.line}`, borderRadius: 10, padding: 6, cursor: "pointer" }}><X size={16} /></button>
        </div>
        {children}
      </div>
      <style>{`@keyframes slideUp { from { transform: translateY(30px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }`}</style>
    </div>
  );
}

function Field({ label, children }) {
  return <div style={{ marginBottom: 14 }}><label style={{ fontSize: 12, fontWeight: 600, color: "#8A8275", display: "block", marginBottom: 6 }}>{label}</label>{children}</div>;
}

function SegBtn({ active, onClick, children }) {
  return <button onClick={onClick} style={{ flex: 1, padding: "10px", borderRadius: 12, border: `1px solid ${active ? COLORS.clay : COLORS.line}`, background: active ? COLORS.clay : "#fff", color: active ? "#fff" : COLORS.ink, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>{children}</button>;
}

function Toast({ text }) {
  return <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", background: COLORS.indigo, color: "#fff", padding: "10px 18px", borderRadius: 999, fontSize: 13, fontWeight: 600, boxShadow: "0 8px 24px rgba(0,0,0,0.18)", zIndex: 60 }}>{text}</div>;
}

const fullCenter = () => ({ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: COLORS.bg, fontFamily: "ui-sans-serif" });
const pillBtn = (bg, color = "#fff", border = "transparent") => ({ display: "flex", alignItems: "center", gap: 6, background: bg, color, border: `1px solid ${border}`, borderRadius: 999, padding: "9px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer" });
const card = () => ({ background: COLORS.card, border: `1px solid ${COLORS.line}`, borderRadius: 16, padding: 16 });
const badge = (bg, color) => ({ display: "inline-flex", alignItems: "center", gap: 4, background: bg, color, fontSize: 11, fontWeight: 700, padding: "5px 9px", borderRadius: 999 });
const inputStyle = () => ({ width: "100%", padding: "11px 13px", borderRadius: 12, border: `1px solid ${COLORS.line}`, fontSize: 14, outline: "none", boxSizing: "border-box", fontFamily: "inherit" });
