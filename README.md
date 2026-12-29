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
3. **On the host**: `sudo tailscale up --ssh --hostname=dsh-host --advertise-tags=tag:dsh-host`, then open the link it prints. A tagged machine loses its owner's access to the tailnet. If your policy is restricted, add a grant for what the stack itself needs, such as a model server, on its one port. For machines that the agents need, see [Access to your tailnet](#access-to-your-tailnet).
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
| [compose.tailnet.yaml](compose.tailnet.yaml) | access from the agents to the machines of your tailnet that you allow | see [Access to your tailnet](#access-to-your-tailnet): **read its warnings first** |

With a Docker add-on, every agent session has full control over the workspace. A deploy fails until the host has the runtime: run the script, then the workflow again.

## Changing something

Open a pull request; merging it deploys. Only the services whose files, settings or secrets changed restart. To go back, revert the commit. Changes to `README.md`, `docs/` and `host/` do not deploy.

- **Updates**: install the [Renovate app](https://github.com/apps/renovate) on your copy and it opens a pull request for each new version. The checks start the new image before you merge.
- **Rotate a secret**: set it again, then run the **deploy** workflow by hand.
- **On the host**: `cd ~/dsh-personal`, then `docker compose ps` or `docker compose logs harness`. The Harness's log contains a sign-in token: do not post it.

## Access to your tailnet

[compose.tailnet.yaml](compose.tailnet.yaml) gives the agents a proxy to your tailnet. It is a machine of its own there, `dsh-agent`, with the tag `tag:dsh-agent`: your Tailscale policy decides what that tag reaches.

> [!WARNING]
> **Every session can use this access, without asking you.** A web page, an issue or a repository that an agent reads can mislead it into doing so. Only allow what you could afford to have misused.
>
> - **Restrict your policy first.** A new tailnet lets every machine reach every other: with that rule, this add-on opens all of them.
> - **Name each machine and each port**, never `*`. Leave out production, backups, this stack's host and your own computers. Prefer a read-only service to SSH, and a user without `sudo` to one with it.
> - **Never open a machine for the agents to `tag:dsh-host` or `tag:dsh-web` instead.** All the containers of the host leave with `tag:dsh-host`, even through the proxy when `tag:dsh-agent` cannot see an address, and other stacks use `tag:dsh-web`. If a Superagent shares the host, it would get the same access, and it acts on text written by other people. Only what the stack itself connects to, a model server or the backup server, stays on `tag:dsh-host`, with one port each.
> - **Never make `tag:dsh-agent` a destination.** Nothing needs to connect to it.
> - **On a shared host, containers are the only wall.** Whoever breaks out of one, in any stack, can take this identity. Use separate hosts if that matters.

1. **Access controls**: merge this into your policy, with the address of your machine instead of `100.64.0.10`. The tests make Tailscale refuse a later change that opens too much; add the machines that must stay out of reach.

   ```jsonc
   "tagOwners": {
     "tag:dsh-agent": ["autogroup:admin"], // the agents
   },
   "grants": [
     { "src": ["tag:dsh-agent"], "dst": ["100.64.0.10"], "ip": ["tcp:22"] },
   ],
   "tests": [
     { "src": "tag:dsh-agent", "accept": ["100.64.0.10:22"], "deny": ["100.64.0.20:22", "tag:dsh-host:22"] },
     { "src": "tag:dsh-host", "deny": ["100.64.0.10:22"] },
   ],
   ```
2. **Trust credentials**: create an OAuth client as in [step 2](#2-tailscale), with the tag `tag:dsh-agent` only. Set its secret: `gh secret set --env production TS_AGENT_CLIENT_SECRET`.
3. **SSH only**: add the machine's line to [config/ssh/known_hosts](config/ssh/known_hosts), under its full name (`my-server.<your tailnet>.ts.net`). Then choose how the agents log in:
   - **Tailscale SSH**, with no key to steal, if the machine has a tag and runs `tailscale up --ssh`. Allow it in your policy, for one user:

     ```jsonc
     "ssh": [
       { "action": "accept", "src": ["tag:dsh-agent"], "dst": ["tag:my-server"], "users": ["agent"] },
     ],
     ```

     Tailscale cannot ask you to confirm these logins: `check` does not work from a tag. Tagging a machine also removes its owner's access, so allow yourself first.
   - **A key**, for any other machine, since Tailscale SSH refuses to go from a tag to a machine of a user: turn on [compose.ssh.yaml](compose.ssh.yaml) too.
4. Add `compose.tailnet.yaml` to `COMPOSE_FILE` and deploy.

Tell the agents what they can reach, always by its full name:

```sh
ssh agent@my-server.<your tailnet>.ts.net
curl --proxy "$TAILNET_PROXY" http://my-server.<your tailnet>.ts.net:8080
```

For other programs, the same port speaks SOCKS5: `socks5h://tailnet-proxy:1055`. Do not set `HTTP_PROXY` or `ALL_PROXY` for everything. Containers that agents start with a Docker add-on cannot use the proxy.

**To cut the access at once**, stop the proxy on the host, which also closes the connections that are open:

```sh
cd ~/dsh-personal && docker compose stop tailnet-proxy
```

The next deploy starts it again. So then remove the `tag:dsh-agent` grants, `ssh` rules and tests from your policy, all together: Tailscale refuses to save a policy whose `accept` test fails. Changing the policy alone is not enough, since a connection that is already open can survive it.

To remove the add-on, take it out of `COMPOSE_FILE`, revoke its OAuth client, then remove the machine `dsh-agent`: while the client exists, the proxy can register again.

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
| `tailnet-proxy` does not become healthy | the `tag:dsh-agent` OAuth client: `docker compose logs tailnet-proxy` on the host |
| The agents cannot reach a machine of the tailnet | no grant from `tag:dsh-agent`, or its short name or address was used instead of its full name |
| GitHub refuses the sign-in address | the GitHub App's callback URL differs from the address of the web UI |
| The host, a VM, crashes or hangs while idle | possibly a CPU set to `migratable='off'`: see [step 1](#1-a-host) |

## Working on this template

This is about the template itself, not your copy of it.

Its shared configuration must stay the same as in [dsh-superagent-template](https://github.com/DshSoftwareFactory/dsh-superagent-template) at all times: a change to something that both have needs a pull request on each. [AGENTS.md](AGENTS.md) says what is shared and how to compare the two.
