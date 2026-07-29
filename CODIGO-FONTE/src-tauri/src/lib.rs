use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectConfig {
    name: String,
    repository: String,
    local_path: String,
    admin_workflow: String,
    stable_workflow: String,
    source_ref: String,
    workflow_ref: String,
    stable_branch: String,
    admin_tag: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseInfo {
    name: String,
    tag_name: String,
    published_at: String,
    url: String,
    prerelease: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RunInfo {
    id: u64,
    status: String,
    conclusion: Option<String>,
    created_at: String,
    url: String,
    title: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Dashboard {
    git_installed: bool,
    gh_installed: bool,
    gh_authenticated: bool,
    gh_user: Option<String>,
    admin_release: Option<ReleaseInfo>,
    stable_release: Option<ReleaseInfo>,
    admin_run: Option<RunInfo>,
    stable_run: Option<RunInfo>,
    local_branch: Option<String>,
    local_dirty: Option<bool>,
    local_summary: Option<String>,
}

fn executable_exists(name: &str) -> bool {
    Command::new(name)
        .arg("--version")
        .output()
        .map(|result| result.status.success())
        .unwrap_or(false)
}

fn gh_path() -> Option<PathBuf> {
    if executable_exists("gh") {
        return Some(PathBuf::from("gh"));
    }
    if let Ok(program_files) = std::env::var("ProgramFiles") {
        let candidate = Path::new(&program_files).join("GitHub CLI").join("gh.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn run_process(program: &Path, args: &[&str]) -> Result<Output, String> {
    Command::new(program)
        .args(args)
        .output()
        .map_err(|error| format!("Não foi possível iniciar {}: {error}", program.display()))
}

fn output_text(output: Output, context: &str) -> Result<String, String> {
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if stderr.is_empty() { stdout } else { stderr };
        Err(format!("{context}: {detail}"))
    }
}

fn gh(args: &[&str], context: &str) -> Result<String, String> {
    let executable = gh_path().ok_or_else(|| "GitHub CLI não está instalado.".to_string())?;
    output_text(run_process(&executable, args)?, context)
}

fn gh_json(args: &[&str], context: &str) -> Result<Value, String> {
    let text = gh(args, context)?;
    serde_json::from_str(&text).map_err(|error| format!("{context}: resposta inválida do GitHub ({error})"))
}

fn parse_release(value: &Value) -> Option<ReleaseInfo> {
    Some(ReleaseInfo {
        name: value.get("name")?.as_str()?.to_string(),
        tag_name: value.get("tagName")?.as_str()?.to_string(),
        published_at: value.get("publishedAt")?.as_str()?.to_string(),
        url: value.get("url")?.as_str()?.to_string(),
        prerelease: value.get("isPrerelease")?.as_bool()?,
    })
}

fn release(project: &ProjectConfig, tag: &str) -> Option<ReleaseInfo> {
    let result = gh_json(
        &[
            "release", "view", tag, "--repo", &project.repository, "--json",
            "name,tagName,isPrerelease,publishedAt,url",
        ],
        "Não foi possível consultar a release",
    ).ok()?;
    parse_release(&result)
}

fn latest_stable_release(project: &ProjectConfig) -> Option<ReleaseInfo> {
    let result = gh_json(
        &[
            "release", "list", "--repo", &project.repository, "--limit", "30", "--json",
            "name,tagName,isPrerelease,publishedAt,url",
        ],
        "Não foi possível consultar as releases",
    ).ok()?;
    result.as_array()?
        .iter()
        .find(|item| item.get("isPrerelease").and_then(Value::as_bool) == Some(false))
        .and_then(parse_release)
}

fn latest_run(project: &ProjectConfig, workflow: &str) -> Option<RunInfo> {
    let result = gh_json(
        &[
            "run", "list", "--repo", &project.repository, "--workflow", workflow, "--limit", "1",
            "--json", "databaseId,status,conclusion,createdAt,url,displayTitle",
        ],
        "Não foi possível consultar o workflow",
    ).ok()?;
    let value = result.as_array()?.first()?;
    Some(RunInfo {
        id: value.get("databaseId")?.as_u64()?,
        status: value.get("status")?.as_str()?.to_string(),
        conclusion: value.get("conclusion").and_then(Value::as_str).map(str::to_string),
        created_at: value.get("createdAt")?.as_str()?.to_string(),
        url: value.get("url")?.as_str()?.to_string(),
        title: value.get("displayTitle")?.as_str()?.to_string(),
    })
}

fn git_local(project: &ProjectConfig, args: &[&str]) -> Option<String> {
    if project.local_path.trim().is_empty() || !Path::new(&project.local_path).is_dir() {
        return None;
    }
    let mut full_args = vec!["-C", project.local_path.as_str()];
    full_args.extend_from_slice(args);
    let output = Command::new("git").args(full_args).output().ok()?;
    if output.status.success() {
        Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        None
    }
}

#[tauri::command]
fn get_dashboard(project: ProjectConfig) -> Result<Dashboard, String> {
    let git_installed = executable_exists("git");
    let gh_installed = gh_path().is_some();
    let gh_authenticated = gh_installed
        && gh(&["auth", "status"], "GitHub não autenticado").is_ok();
    let gh_user = if gh_authenticated {
        gh(
            &["api", "user", "--jq", ".login"],
            "Não foi possível identificar o usuário",
        ).ok()
    } else {
        None
    };

    let (admin_release, stable_release, admin_run, stable_run) = if gh_authenticated {
        (
            release(&project, &project.admin_tag),
            latest_stable_release(&project),
            latest_run(&project, &project.admin_workflow),
            latest_run(&project, &project.stable_workflow),
        )
    } else {
        (None, None, None, None)
    };

    let local_branch = git_local(&project, &["branch", "--show-current"]);
    let local_summary = git_local(&project, &["status", "--short"]);
    let local_dirty = local_summary.as_ref().map(|status| !status.is_empty());

    Ok(Dashboard {
        git_installed,
        gh_installed,
        gh_authenticated,
        gh_user,
        admin_release,
        stable_release,
        admin_run,
        stable_run,
        local_branch,
        local_dirty,
        local_summary,
    })
}

fn validate_admin_version(version: &str) -> Result<(), String> {
    let valid_suffix = version.contains("-beta.") || version.contains("-rc.");
    let parts = version.split('-').next().unwrap_or("").split('.').collect::<Vec<_>>();
    if parts.len() == 3 && parts.iter().all(|part| part.parse::<u64>().is_ok()) && valid_suffix {
        Ok(())
    } else {
        Err("Use uma versão como 0.1.0-beta.1 ou 0.1.0-rc.1.".to_string())
    }
}

fn validate_stable_version(version: &str) -> Result<(), String> {
    let parts = version.split('.').collect::<Vec<_>>();
    if parts.len() == 3 && parts.iter().all(|part| part.parse::<u64>().is_ok()) {
        Ok(())
    } else {
        Err("Use uma versão oficial como 0.1.0, sem beta ou rc.".to_string())
    }
}

#[tauri::command]
fn publish_admin_test(project: ProjectConfig, version: String) -> Result<String, String> {
    validate_admin_version(&version)?;
    gh(
        &[
            "workflow", "run", &project.admin_workflow,
            "--repo", &project.repository,
            "--ref", &project.workflow_ref,
            "-f", &format!("source_ref={}", project.source_ref),
            "-f", &format!("version={version}"),
        ],
        "Não foi possível iniciar a versão Admin Test",
    )?;
    Ok(format!(
        "Admin Test {version} iniciado. O painel atualizará o andamento automaticamente."
    ))
}

fn ref_sha(project: &ProjectConfig, git_ref: &str) -> Result<String, String> {
    gh(
        &[
            "api", &format!("repos/{}/git/ref/{git_ref}", project.repository),
            "--jq", ".object.sha",
        ],
        &format!("Não foi possível localizar {git_ref}"),
    )
}

fn commit_tree(project: &ProjectConfig, sha: &str) -> Result<String, String> {
    gh(
        &[
            "api", &format!("repos/{}/commits/{sha}", project.repository),
            "--jq", ".commit.tree.sha",
        ],
        "Não foi possível comparar o conteúdo testado",
    )
}

fn configured_source_version(project: &ProjectConfig) -> Result<String, String> {
    let endpoint = format!(
        "repos/{}/contents/package.json?ref={}",
        project.repository, project.source_ref
    );
    let package_json = gh(
        &[
            "api",
            "-H",
            "Accept: application/vnd.github.raw+json",
            &endpoint,
        ],
        "Não foi possível conferir a versão definida no projeto",
    )?;
    let parsed: Value = serde_json::from_str(&package_json)
        .map_err(|error| format!("package.json do projeto é inválido: {error}"))?;
    parsed
        .get("version")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "O package.json não contém uma versão.".to_string())
}

#[tauri::command]
fn promote_to_stable(project: ProjectConfig, version: String) -> Result<String, String> {
    validate_stable_version(&version)?;

    if let Some(run) = latest_run(&project, &project.admin_workflow) {
        if run.status != "completed" || run.conclusion.as_deref() != Some("success") {
            return Err(
                "A execução mais recente do Admin Test ainda não terminou com sucesso. Aguarde ou corrija o erro antes da versão oficial."
                    .to_string(),
            );
        }
    }

    let tested_sha = ref_sha(&project, &format!("tags/{}", project.admin_tag))?;
    let staging_sha = ref_sha(&project, &format!("heads/{}", project.source_ref))?;
    let tested_tree = commit_tree(&project, &tested_sha)?;
    let staging_tree = commit_tree(&project, &staging_sha)?;
    if tested_tree != staging_tree {
        return Err(
            "O branch de teste mudou depois do último Admin Test. Publique e teste um novo Admin Test antes da versão oficial."
                .to_string(),
        );
    }

    let source_version = configured_source_version(&project)?;
    if source_version != version {
        return Err(format!(
            "O código testado está configurado como versão {source_version}, mas você pediu {version}. Ajuste a versão no projeto, publique outro Admin Test e tente novamente."
        ));
    }

    let merge_message = format!("Promover {} testado para v{version}", project.source_ref);
    let merge_result = gh(
        &[
            "api", "--method", "POST",
            &format!("repos/{}/merges", project.repository),
            "-f", &format!("base={}", project.stable_branch),
            "-f", &format!("head={}", project.source_ref),
            "-f", &format!("commit_message={merge_message}"),
        ],
        "Não foi possível promover o branch testado para o branch oficial",
    );

    if let Err(error) = merge_result {
        if !error.contains("No commits between") {
            return Err(error);
        }
    }

    gh(
        &[
            "workflow", "run", &project.stable_workflow,
            "--repo", &project.repository,
            "--ref", &project.stable_branch,
            "-f", &format!("version={version}"),
        ],
        "O código foi promovido, mas não foi possível iniciar a release oficial",
    )?;

    Ok(format!(
        "Versão oficial {version} iniciada. O GitHub fará as verificações antes de publicar."
    ))
}

#[tauri::command]
fn download_release(project: ProjectConfig, tag: String, label: String) -> Result<String, String> {
    let user_profile = std::env::var("USERPROFILE")
        .map_err(|_| "Não foi possível localizar sua pasta de usuário.".to_string())?;
    let safe_name = project.name.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "-");
    let destination = Path::new(&user_profile)
        .join("Downloads")
        .join("DMH DEV MANAGER")
        .join(safe_name);
    std::fs::create_dir_all(&destination)
        .map_err(|error| format!("Não foi possível criar a pasta de downloads: {error}"))?;
    let destination_text = destination.to_string_lossy().to_string();

    gh(
        &[
            "release", "download", &tag,
            "--repo", &project.repository,
            "--pattern", "*.exe",
            "--dir", &destination_text,
            "--clobber",
        ],
        "Não foi possível baixar o instalador",
    )?;

    Command::new("explorer")
        .arg(&destination)
        .spawn()
        .map_err(|error| format!("O download terminou, mas a pasta não pôde ser aberta: {error}"))?;
    Ok(format!("{label} baixado em {}", destination.display()))
}

#[tauri::command]
fn install_github_cli() -> Result<String, String> {
    Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Start-Process powershell -Verb RunAs -ArgumentList '-NoExit','-Command','winget install --id GitHub.cli --exact --source winget --accept-package-agreements --accept-source-agreements; Write-Host \"\"; Write-Host \"Instalação concluída. Feche esta janela e clique em Atualizar no DEV MANAGER.\"'",
        ])
        .spawn()
        .map_err(|error| format!("Não foi possível abrir o instalador: {error}"))?;
    Ok("Instalação aberta em uma janela separada.".to_string())
}

#[tauri::command]
fn login_github() -> Result<String, String> {
    let executable = gh_path().ok_or_else(|| "Instale o GitHub CLI primeiro.".to_string())?;
    let gh = executable.to_string_lossy();
    let command = format!(
        "& '{}' auth login --web; Write-Host ''; Write-Host 'Login concluído. Você pode fechar esta janela.'",
        gh.replace('\'', "''")
    );
    Command::new("cmd")
        .args([
            "/C",
            "start",
            "DMH GitHub Login",
            "powershell",
            "-NoExit",
            "-NoProfile",
            "-Command",
            &command,
        ])
        .spawn()
        .map_err(|error| format!("Não foi possível abrir o login: {error}"))?;
    Ok("Login do GitHub aberto em uma janela separada.".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_dashboard,
            publish_admin_test,
            promote_to_stable,
            download_release,
            install_github_cli,
            login_github,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o DMH Dev Manager");
}
