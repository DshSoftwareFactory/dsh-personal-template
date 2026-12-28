# Personal DSH Software Factory, deployed from Git

A template for your own always-on [DSH Software Factory](https://github.com/DshSoftwareFactory/dsh-software-factory): a coding agent in a container on your server, that you open from any of your devices. Its settings live in your copy of this repository, and merging a change deploys it.

To have an agent answer the issues of a GitHub repository instead, use [dsh-superagent-template](https://github.com/DshSoftwareFactory/dsh-superagent-template).

- **Tailnet only.** The web UI has its own name and HTTPS certificate on your [Tailscale](https://tailscale.com) network. No port is published, and no container can use the host's Docker socket.
- **Sign in with GitHub**, for the accounts you list.
- **Everything pinned**, and checked before it deploys: a change that does not start in CI never reaches your server.

> [!NOTE]
> This template is new. If a step does not work as written, please [open an issue](https://github.com/DshSoftwareFactory/dsh-personal-template/issues).

## Setup

Select **Use this template**, then follow the steps in your copy. Its first workflow run fails and lists what is left to fill in; nothing is deployed until then.

The repository will hold no secret, so it can be public. In a private one, environments and rulesets (step 6) need a paid GitHub plan.

### 1. A host

Any Linux machine with Docker Engine 28.1 or later, Docker Compose, Tailscale, `jq`, `rsync`, and a user with uid 1000 who can run `docker`. For a new Ubuntu VPS or VM, [host/cloud-init.yaml](host/cloud-init.yaml) installs all of it. Plan 4 GB of memory for the Harness and 3 GB more for the Docker add-on.

For a VM of your own that will run the Kata add-on, turn on nested virtualization and use the CPU mode `host-passthrough` with `migratable='on'`. With `migratable='off'`, a VM's kernel [panicked while idle](https://github.com/DshSoftwareFactory/dsh-software-factory/issues/421): it saw a CPU feature (shadow stacks) without the state it needs to use it. On Unraid, which has no tool to build a cloud-init ISO, [this script](https://github.com/louisremi/dsh-software-factory-superagent-config/blob/main/host/create-vm.sh) creates such a VM; it reads the `cloud-init.yaml` next to it.

This stack can share a host with one made from the Superagent template. Separate hosts are safer: a Superagent acts on text written by other people.

### 2. Tailscale

In the [admin console](https://login.tailscale.com/admin):

1. **DNS**: turn on MagicDNS and HTTPS Certificates.
2. **Access controls**: merge this into your policy.

   ```jsonc
   "tagOwners": {
     "tag:dsh-ci":   ["autogroup:admin"], // the deploy job
     "tag:dsh-host": ["autogroup:admin"], // the host
     "tag:dsh-web":  ["autogroup:admin"], // the web UI
   },
   "grants": [
     // Not needed while your policy lets everything reach everything.
     { "src": ["tag:dsh-ci"],       "dst": ["tag:dsh-host"], "ip": ["tcp:22"] },
     { "src": ["autogroup:admin"],  "dst": ["tag:dsh-host"], "ip": ["tcp:22"] },
     { "src": ["autogroup:member"], "dst": ["tag:dsh-web"],  "ip": ["tcp:443"] },
   ],
   "ssh": [
     { "action": "accept", "src": ["tag:dsh-ci"],      "dst": ["tag:dsh-host"], "users": ["ubuntu"] },
     { "action": "accept", "src": ["autogroup:admin"], "dst": ["tag:dsh-host"], "users": ["ubuntu"] },
   ],
   ```

   Never use `tag:dsh-host` as the source of an `ssh` rule: the agents' traffic leaves with the host's identity, so they could log in too.
3. **On the host**: `sudo tailscale up --ssh --hostname=dsh-host --advertise-tags=tag:dsh-host`, then open the link it prints. A tagged machine loses its owner's access to the tailnet. If your policy is restricted, add a grant for each machine the agents need, such as a model server.
4. **[Trust credentials](https://console.tailscale.com/admin/settings/trust-credentials)**: create two OAuth clients (**Credential → OAuth**), each with the scope *Auth Keys: Write* only. Give one the tag `tag:dsh-ci`, for the deploy job, and the other `tag:dsh-web`, for the web UI. Copy each secret before you select **Done**: it is shown only once. They do not expire.

### 3. Sign-in

Create a [GitHub App](https://github.com/settings/apps/new):

- **Homepage URL**: `https://dsh.<your tailnet>.ts.net`
- **Callback URL**: `https://dsh.<your tailnet>.ts.net/auth/github/callback`, without wildcard matching
- **Webhook**: not active. **Permissions**: none.
- **Where can this app be installed**: *Any account* if somebody else will sign in too. Only the accounts you list get in.

Generate a client secret. Do not install the app, and do not create a private key. More in the [sign-in guide](https://github.com/DshSoftwareFactory/dsh-software-factory/blob/main/docs/github-login.md).

### 4. Secrets

In your copy, create the environment `production` (**Settings → Environments**) and limit its deployment branches to `main`. Then, for each secret, run this and paste the value:

```sh
gh secret set --env production NAME
```

| Secret | Value |
| --- | --- |
| `TS_DEPLOY_CLIENT_ID`, `TS_DEPLOY_CLIENT_SECRET` | the OAuth client with `tag:dsh-ci` |
| `TS_WEB_CLIENT_SECRET` | the secret of the OAuth client with `tag:dsh-web` |
| `DSH_GITHUB_CLIENT_SECRET` | the GitHub App's client secret |
| `DEEPSEEK_API_KEY` | your DeepSeek key, unless you remove `compose.deepseek.yaml` from `COMPOSE_FILE` |

### 5. Settings

Fill in [stack.env](stack.env). `grep -rn REPLACE_ME .` lists what is left.

### 6. Deploy

Push to `main`. When the workflow is green, open `https://dsh.<your tailnet>.ts.net`.

Then add a ruleset on `main` that requires a pull request and the `validate` check: whoever can push to `main` controls the host.

## Add-ons

Turn one on by adding its file to `COMPOSE_FILE` in [stack.env](stack.env), separated by a colon.

| File | What it adds | What it needs |
| --- | --- | --- |
| [compose.docker-kata.yaml](compose.docker-kata.yaml) | a Docker daemon for the agents, in its own microVM | KVM (in a VM: nested virtualization and the CPU settings of [step 1](#1-a-host)), and once on the host: `sudo ~/dsh-personal/host/install-kata.sh` |
| [compose.docker-sysbox.yaml](compose.docker-sysbox.yaml) | the same without KVM, sharing the host's kernel | [host/install-sysbox.sh](host/install-sysbox.sh), run on the host before the first deploy (it refuses to run while containers exist) |
| [compose.providers.yaml](compose.providers.yaml) | your own model providers, in [config/providers.patch.yml](config/providers.patch.yml) | secret `PROVIDER_API_KEY` |
| [compose.backup.yaml](compose.backup.yaml) | an encrypted backup every night | see [Backups](#backups) |
| [compose.ssh.yaml](compose.ssh.yaml) | SSH from the agents to your machines, listed in [config/ssh](config/ssh) | secret `SSH_PRIVATE_KEY`: `gh secret set --env production SSH_PRIVATE_KEY < key` |

With a Docker add-on, every agent session has full control over the workspace. A deploy fails until the host has the runtime: run the script, then the workflow again.

## Changing something

Open a pull request; merging it deploys. Only the services whose files, settings or secrets changed restart. To go back, revert the commit. Changes to `README.md`, `docs/` and `host/` do not deploy.

- **Updates**: install the [Renovate app](https://github.com/apps/renovate) on your copy and it opens a pull request for each new version. The checks start the new image before you merge.
- **Rotate a secret**: set it again, then run the **deploy** workflow by hand.
- **On the host**: `cd ~/dsh-personal`, then `docker compose ps` or `docker compose logs harness`. The Harness's log contains a sign-in token: do not post it.

## Backups

[compose.backup.yaml](compose.backup.yaml) saves the workspace and the Harness home (sessions, settings, logins) with [restic](https://restic.net) every night at 03:00, except what [backup/excludes.txt](backup/excludes.txt) lists.

1. Run a [restic REST server](https://github.com/restic/rest-server) on another machine, with a user for this stack. With `--append-only`, a compromised host cannot delete old backups; remove them from the server itself.
2. Set `RESTIC_REPOSITORY` and `RESTIC_REST_USERNAME` in [stack.env](stack.env).
3. Set the secrets `RESTIC_REST_PASSWORD` (the user's password) and `RESTIC_PASSWORD` (the encryption key). **Without `RESTIC_PASSWORD` nothing can be restored**, and GitHub never shows it again: keep a copy elsewhere.
4. Optional: `BACKUP_HEALTHCHECK_URL`, a [healthchecks.io](https://healthchecks.io) ping address that tells you when a backup fails or is late.

On the host, in `~/dsh-personal`:

```sh
docker compose exec backup /backup/run.sh once        # back up now

docker compose stop harness                           # restore the latest backup
docker compose run --rm -v dsh-personal_home:/restore/dsh \
  -v dsh-personal_workspace:/restore/workspace backup restore
docker compose start harness
```

Restoring replaces the files that are in the backup and keeps the others. On a new host, deploy once first.

## If it does not work

| Symptom | Cause |
| --- | --- |
| The deploy says that the web node has another name | `TAILNET` or `NODE_NAME` is wrong, or an old machine holds the name: remove it from the tailnet |
| The deploy cannot reach the host | `DEPLOY_HOST`, or the `ssh` rule of step 2 |
| `tailscale` does not become healthy | the `tag:dsh-web` OAuth client: `docker compose logs tailscale` on the host |
| GitHub refuses the sign-in address | the GitHub App's callback URL differs from the address of the web UI |
| The host, a VM, crashes or hangs while idle | possibly a CPU set to `migratable='off'`: see [step 1](#1-a-host) |

## Working on this template

This is about the template itself, not your copy of it.

Its shared configuration must stay the same as in [dsh-superagent-template](https://github.com/DshSoftwareFactory/dsh-superagent-template) at all times: a change to something that both have needs a pull request on each. [AGENTS.md](AGENTS.md) says what is shared and how to compare the two.
