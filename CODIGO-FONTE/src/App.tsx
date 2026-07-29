import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AlertCircle,
  Check,
  ChevronRight,
  CircleDot,
  Download,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Github,
  LoaderCircle,
  PackageCheck,
  Plus,
  RefreshCw,
  Rocket,
  Settings,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Dashboard, ProjectConfig, RunInfo } from "./types";

const defaultProject: ProjectConfig = {
  id: "dmh-kontakte",
  name: "DMH Kontakte und Kalender",
  repository: "devjuliusotto/DMHKontaktApp",
  localPath: "",
  adminWorkflow: "admin-test.yml",
  stableWorkflow: "release.yml",
  sourceRef: "staging",
  workflowRef: "main",
  stableBranch: "main",
  adminTag: "admin-test",
};

const emptyDashboard: Dashboard = {
  gitInstalled: false,
  ghInstalled: false,
  ghAuthenticated: false,
  ghUser: null,
  adminRelease: null,
  stableRelease: null,
  adminRun: null,
  stableRun: null,
  localBranch: null,
  localDirty: null,
  localSummary: null,
};

function readProjects(): ProjectConfig[] {
  try {
    const saved = localStorage.getItem("dmh-dev-manager-projects");
    if (saved) return JSON.parse(saved) as ProjectConfig[];
  } catch {
    // A configuração padrão continua utilizável.
  }
  return [defaultProject];
}

function releaseVersion(name?: string | null): string {
  if (!name) return "—";
  return name.match(/\d+\.\d+\.\d+(?:-(?:beta|rc)\.\d+)?/)?.[0] ?? name;
}

function suggestedBeta(current?: string | null): string {
  const match = current?.match(/(\d+)\.(\d+)\.(\d+)-(beta|rc)\.(\d+)/);
  if (match) return `${match[1]}.${match[2]}.${match[3]}-${match[4]}.${Number(match[5]) + 1}`;
  return "0.1.0-beta.1";
}

function suggestedStable(current?: string | null): string {
  const match = current?.match(/(\d+)\.(\d+)\.(\d+)/);
  if (match) return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
  return "0.1.0";
}

function formatDate(value?: string | null): string {
  if (!value) return "Ainda não publicado";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function RunBadge({ run }: { run: RunInfo | null }) {
  if (!run) return <span className="status neutral">Sem execução</span>;
  const running = run.status !== "completed";
  const success = run.conclusion === "success";
  const className = running ? "running" : success ? "success" : "error";
  const text = running ? "Em andamento" : success ? "Concluído" : "Falhou";
  return (
    <button className={`status ${className}`} onClick={() => openUrl(run.url)}>
      {running ? <LoaderCircle className="spin" size={14} /> : success ? <Check size={14} /> : <AlertCircle size={14} />}
      {text}
    </button>
  );
}

function App() {
  const [projects, setProjects] = useState<ProjectConfig[]>(readProjects);
  const [selectedId, setSelectedId] = useState(() => readProjects()[0]?.id ?? defaultProject.id);
  const [dashboard, setDashboard] = useState<Dashboard>(emptyDashboard);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [confirmPromotion, setConfirmPromotion] = useState(false);
  const [betaTouched, setBetaTouched] = useState(false);
  const [stableTouched, setStableTouched] = useState(false);
  const [betaVersion, setBetaVersion] = useState("0.1.0-beta.1");
  const [stableVersion, setStableVersion] = useState("0.1.0");

  const project = useMemo(
    () => projects.find((item) => item.id === selectedId) ?? projects[0] ?? defaultProject,
    [projects, selectedId],
  );

  useEffect(() => {
    localStorage.setItem("dmh-dev-manager-projects", JSON.stringify(projects));
  }, [projects]);

  async function refresh(silent = false) {
    if (!silent) setLoading(true);
    setNotice(null);
    try {
      const result = await invoke<Dashboard>("get_dashboard", { project });
      setDashboard(result);
      if (!betaTouched) setBetaVersion(suggestedBeta(result.adminRelease?.name));
      if (!stableTouched) setStableVersion(suggestedStable(result.stableRelease?.name));
    } catch (error) {
      setNotice({ kind: "error", text: String(error) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setBetaTouched(false);
    setStableTouched(false);
    void refresh();
    const timer = window.setInterval(() => void refresh(true), 20_000);
    return () => window.clearInterval(timer);
  }, [project.id]);

  async function execute(label: string, command: string, args: Record<string, unknown>) {
    setBusy(label);
    setNotice(null);
    try {
      const result = await invoke<string>(command, args);
      setNotice({ kind: "ok", text: result });
      await refresh(true);
      return true;
    } catch (error) {
      setNotice({ kind: "error", text: String(error) });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function chooseFolder() {
    const selected = await open({ directory: true, multiple: false, title: "Selecione a pasta local do projeto" });
    if (typeof selected === "string") updateProject({ localPath: selected });
  }

  function updateProject(changes: Partial<ProjectConfig>) {
    setProjects((current) => current.map((item) => (item.id === project.id ? { ...item, ...changes } : item)));
  }

  async function publishAdmin() {
    await execute("admin", "publish_admin_test", { project, version: betaVersion });
  }

  async function promote() {
    const ok = await execute("stable", "promote_to_stable", { project, version: stableVersion });
    if (ok) setConfirmPromotion(false);
  }

  async function download(tag: string, label: string) {
    await execute(`download-${tag}`, "download_release", { project, tag, label });
  }

  function addProject(config: ProjectConfig) {
    setProjects((current) => [...current, config]);
    setSelectedId(config.id);
    setShowAdd(false);
  }

  function removeProject() {
    if (projects.length === 1) return;
    const remaining = projects.filter((item) => item.id !== project.id);
    setProjects(remaining);
    setSelectedId(remaining[0].id);
  }

  const ready = dashboard.ghInstalled && dashboard.ghAuthenticated;
  const adminTag = project.adminTag;
  const stableTag = dashboard.stableRelease?.tagName ?? `v${stableVersion}`;

  return (
    <div className="app-shell">
      <aside>
        <div className="brand">
          <div className="brand-mark"><GitBranch size={22} /></div>
          <div><strong>DEV MANAGER</strong><span>Release Center</span></div>
        </div>

        <div className="side-label">PROJETOS</div>
        <nav>
          {projects.map((item) => (
            <button
              key={item.id}
              className={item.id === project.id ? "project active" : "project"}
              onClick={() => setSelectedId(item.id)}
            >
              <FolderGit2 size={18} />
              <span>{item.name}</span>
              {item.id === project.id && <ChevronRight size={16} />}
            </button>
          ))}
          <button className="add-project" onClick={() => setShowAdd(true)}><Plus size={17} /> Adicionar projeto</button>
        </nav>

        <div className="sidebar-bottom">
          <button onClick={() => setShowSettings(true)}><Settings size={18} /> Configurações</button>
          <div className="identity">
            <Github size={17} />
            <div>
              <strong>{dashboard.ghUser ?? "GitHub desconectado"}</strong>
              <span>{dashboard.ghAuthenticated ? "Autenticado" : "Configuração necessária"}</span>
            </div>
            <span className={`dot ${dashboard.ghAuthenticated ? "online" : ""}`} />
          </div>
        </div>
      </aside>

      <main>
        <header>
          <div>
            <div className="eyebrow">CENTRAL DE PUBLICAÇÃO</div>
            <h1>{project.name}</h1>
            <p>{project.repository}</p>
          </div>
          <button className="icon-button" title="Atualizar" onClick={() => refresh()} disabled={loading}>
            <RefreshCw className={loading ? "spin" : ""} size={20} />
          </button>
        </header>

        {!ready && !loading && (
          <section className="onboarding">
            <div className="onboarding-icon"><Terminal size={24} /></div>
            <div>
              <h2>Conecte o DEV MANAGER ao GitHub</h2>
              <p>
                O aplicativo usa o GitHub CLI para publicar com segurança. Nenhuma senha ou token fica salvo aqui.
              </p>
            </div>
            {!dashboard.ghInstalled ? (
              <button onClick={() => execute("install-gh", "install_github_cli", {})}>
                {busy === "install-gh" ? <LoaderCircle className="spin" /> : <Download />} Instalar GitHub CLI
              </button>
            ) : (
              <button onClick={() => execute("login-gh", "login_github", {})}>
                <Github /> Entrar no GitHub
              </button>
            )}
          </section>
        )}

        {notice && (
          <div className={`notice ${notice.kind}`}>
            {notice.kind === "ok" ? <Check size={18} /> : <AlertCircle size={18} />}
            <span>{notice.text}</span>
            <button onClick={() => setNotice(null)}><X size={16} /></button>
          </div>
        )}

        <section className="flow">
          <div className="flow-line" />
          <div className="flow-step active"><span>1</span><div><strong>Desenvolver</strong><small>branch {project.sourceRef}</small></div></div>
          <ChevronRight />
          <div className="flow-step test"><span>2</span><div><strong>Admin Test</strong><small>testar com dados reais</small></div></div>
          <ChevronRight />
          <div className="flow-step stable"><span>3</span><div><strong>Oficial</strong><small>publicar para usuárias</small></div></div>
        </section>

        <div className="cards">
          <section className="release-card test-card">
            <div className="card-top">
              <div className="card-icon"><CircleDot /></div>
              <div>
                <div className="card-kicker">CANAL DE TESTE</div>
                <h2>Admin Test</h2>
              </div>
              <RunBadge run={dashboard.adminRun} />
            </div>
            <div className="version-block">
              <span>ÚLTIMA VERSÃO</span>
              <strong>{releaseVersion(dashboard.adminRelease?.name)}</strong>
              <small>{formatDate(dashboard.adminRelease?.publishedAt)}</small>
            </div>
            <label>
              Próxima versão de teste
              <input
                value={betaVersion}
                onChange={(event) => { setBetaTouched(true); setBetaVersion(event.target.value); }}
                placeholder="0.1.0-beta.1"
              />
            </label>
            <p className="hint">Gera um instalador isolado. Não atualiza o aplicativo oficial.</p>
            <button className="primary test-action" disabled={!ready || busy !== null} onClick={publishAdmin}>
              {busy === "admin" ? <LoaderCircle className="spin" /> : <Rocket />}
              Publicar Admin Test
            </button>
            <button
              className="secondary"
              disabled={!ready || !dashboard.adminRelease || busy !== null}
              onClick={() => download(adminTag, "Admin Test")}
            >
              {busy === `download-${adminTag}` ? <LoaderCircle className="spin" /> : <Download />}
              Baixar instalador de teste
            </button>
            {dashboard.adminRelease && (
              <button className="text-button" onClick={() => openUrl(dashboard.adminRelease!.url)}>
                Ver release no GitHub <ExternalLink size={14} />
              </button>
            )}
          </section>

          <section className="release-card stable-card">
            <div className="card-top">
              <div className="card-icon"><ShieldCheck /></div>
              <div>
                <div className="card-kicker">CANAL PÚBLICO</div>
                <h2>Versão oficial</h2>
              </div>
              <RunBadge run={dashboard.stableRun} />
            </div>
            <div className="version-block">
              <span>ÚLTIMA VERSÃO</span>
              <strong>{releaseVersion(dashboard.stableRelease?.name)}</strong>
              <small>{formatDate(dashboard.stableRelease?.publishedAt)}</small>
            </div>
            <label>
              Próxima versão oficial
              <input
                value={stableVersion}
                onChange={(event) => { setStableTouched(true); setStableVersion(event.target.value); }}
                placeholder="0.1.0"
              />
            </label>
            <p className="hint">Só promove o mesmo código aprovado no Admin Test.</p>
            <button
              className="primary stable-action"
              disabled={!ready || !dashboard.adminRelease || busy !== null}
              onClick={() => setConfirmPromotion(true)}
            >
              <PackageCheck /> Promover para oficial
            </button>
            <button
              className="secondary"
              disabled={!ready || !dashboard.stableRelease || busy !== null}
              onClick={() => download(stableTag, "Oficial")}
            >
              {busy === `download-${stableTag}` ? <LoaderCircle className="spin" /> : <Download />}
              Baixar instalador oficial
            </button>
            {dashboard.stableRelease && (
              <button className="text-button" onClick={() => openUrl(dashboard.stableRelease!.url)}>
                Ver release no GitHub <ExternalLink size={14} />
              </button>
            )}
          </section>
        </div>

        <section className="local-state">
          <div><GitBranch size={18} /><span>Branch local</span><strong>{dashboard.localBranch ?? "Pasta não selecionada"}</strong></div>
          <div>
            {dashboard.localDirty === false ? <Check size={18} /> : <AlertCircle size={18} />}
            <span>Arquivos locais</span>
            <strong>{dashboard.localDirty == null ? "—" : dashboard.localDirty ? "Alterações pendentes" : "Tudo salvo"}</strong>
          </div>
          <button onClick={() => setShowSettings(true)}>Configurar pasta local <ChevronRight size={15} /></button>
        </section>
      </main>

      {confirmPromotion && (
        <div className="modal-backdrop">
          <div className="modal confirm-modal">
            <div className="confirm-icon"><ShieldCheck size={28} /></div>
            <h2>Publicar {stableVersion} para todas as usuárias?</h2>
            <p>
              O DEV MANAGER verificará se o código é exatamente o último Admin Test, promoverá
              <strong> {project.sourceRef}</strong> para <strong>{project.stableBranch}</strong> e iniciará a release oficial.
            </p>
            <div className="safety-row"><Check size={18} /><span>Nenhum conteúdo diferente do testado será aceito.</span></div>
            <div className="modal-actions">
              <button className="secondary" onClick={() => setConfirmPromotion(false)} disabled={busy !== null}>Cancelar</button>
              <button className="primary stable-action" onClick={promote} disabled={busy !== null}>
                {busy === "stable" ? <LoaderCircle className="spin" /> : <Rocket />} Sim, publicar oficialmente
              </button>
            </div>
          </div>
        </div>
      )}

      {showSettings && (
        <div className="modal-backdrop">
          <div className="modal settings-modal">
            <button className="modal-close" onClick={() => setShowSettings(false)}><X /></button>
            <h2>Configurar projeto</h2>
            <p>Essas informações dizem ao DEV MANAGER onde estão o código e os workflows.</p>
            <div className="form-grid">
              <label>Nome<input value={project.name} onChange={(e) => updateProject({ name: e.target.value })} /></label>
              <label>Repositório GitHub<input value={project.repository} onChange={(e) => updateProject({ repository: e.target.value })} /></label>
              <label className="full">Pasta local<div className="input-action"><input value={project.localPath} onChange={(e) => updateProject({ localPath: e.target.value })} placeholder="Opcional" /><button onClick={chooseFolder}>Escolher</button></div></label>
              <label>Branch de teste<input value={project.sourceRef} onChange={(e) => updateProject({ sourceRef: e.target.value })} /></label>
              <label>Branch oficial<input value={project.stableBranch} onChange={(e) => updateProject({ stableBranch: e.target.value })} /></label>
              <label>Workflow Admin Test<input value={project.adminWorkflow} onChange={(e) => updateProject({ adminWorkflow: e.target.value })} /></label>
              <label>Workflow oficial<input value={project.stableWorkflow} onChange={(e) => updateProject({ stableWorkflow: e.target.value })} /></label>
            </div>
            <div className="modal-actions between">
              <button className="danger-text" disabled={projects.length === 1} onClick={removeProject}><Trash2 size={16} /> Remover projeto</button>
              <button className="primary" onClick={() => { setShowSettings(false); void refresh(); }}><Check /> Salvar</button>
            </div>
          </div>
        </div>
      )}

      {showAdd && <AddProjectModal onClose={() => setShowAdd(false)} onAdd={addProject} />}
    </div>
  );
}

function AddProjectModal({ onClose, onAdd }: { onClose: () => void; onAdd: (project: ProjectConfig) => void }) {
  const [name, setName] = useState("");
  const [repository, setRepository] = useState("");
  const valid = name.trim() && /^[^/]+\/[^/]+$/.test(repository.trim());
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <button className="modal-close" onClick={onClose}><X /></button>
        <h2>Adicionar projeto</h2>
        <p>O projeto deve usar workflows de Admin Test e release oficial compatíveis.</p>
        <label>Nome do aplicativo<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Meu aplicativo" /></label>
        <label>Repositório GitHub<input value={repository} onChange={(e) => setRepository(e.target.value)} placeholder="organização/repositório" /></label>
        <div className="modal-actions">
          <button className="secondary" onClick={onClose}>Cancelar</button>
          <button
            className="primary"
            disabled={!valid}
            onClick={() => onAdd({ ...defaultProject, id: crypto.randomUUID(), name: name.trim(), repository: repository.trim() })}
          >
            <Plus /> Adicionar
          </button>
        </div>
      </div>
    </div>
  );
}

export default App;
