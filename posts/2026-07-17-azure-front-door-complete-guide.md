---
layout: post.njk
title: "Azure Front Door: Deployment, Key Settings, and Edge Features"
date: 2026-07-17
updated: 2026-11-30
tags: [posts, azure, networking, front-door, cdn, waf, edge-actions, load-balancing]
category: Networking
excerpt: "Deploy Azure Front Door and understand its key routing, caching, and WAF settings. Updated with Premium mTLS, JWT authentication policy preview, and current Edge Actions capabilities and limitations."
---
<!-- markdownlint-disable -->

# Azure Front Door: Deployment, Key Settings, and Edge Features

Every millisecond between your users and your app is a tax. A user in Sydney hitting an origin in East US pays that tax on every request: TLS handshakes, round trips, cold connections. Azure Front Door is Microsoft's answer: a global entry point that terminates connections close to the user, routes intelligently to the healthiest and fastest origin, caches what it can, and inspects everything through a web application firewall before it ever reaches your code.

This post covers Front Door deployment, key settings, and edge capabilities using Microsoft's documentation. **Reviewed November 30, 2026:** Premium mTLS is generally available, JWT authentication policies are in public preview, and Edge Actions client-response invocations have a documented temporary outage. Check the linked service guidance before enabling a feature.

## What Is Azure Front Door?

Azure Front Door is an **advanced content delivery network (CDN) for the cloud** that combines global load balancing, dynamic and static site acceleration, TLS offload, caching, and a web application firewall into a single service. It uses Microsoft's global edge network, [global and local points of presence (PoPs)](https://learn.microsoft.com/en-us/azure/frontdoor/edge-locations-by-region) positioned close to users, to deliver content fast and reliably, per the [Azure Front Door overview](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-overview).

<figure>
  <a href="https://learn.microsoft.com/en-us/azure/frontdoor/front-door-overview">
    <img src="https://learn.microsoft.com/en-us/azure/frontdoor/media/overview/front-door-overview.png" alt="Diagram of Azure Front Door routing user traffic from the edge to backend endpoints across regions">
  </a>
  <figcaption>Azure Front Door routes user traffic from the nearest edge PoP to the best backend. Source: Microsoft Learn</figcaption>
</figure>

Front Door operates at **OSI Layer 7** (the application layer), which means it makes decisions based on HTTP/HTTPS attributes (hostnames, paths, headers), not just IP and port. Because it terminates the client connection at the edge and opens a separate connection to your origin, it can offload TLS, cache responses, rewrite requests, and run WAF inspection before traffic reaches your servers.

Per the [overview docs](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-overview), the key benefits include:

- **Global scale on Microsoft's network**: global and local edge locations connected to Azure over Microsoft's WAN. Use the current [edge-location list](https://learn.microsoft.com/azure/frontdoor/edge-locations-by-region), rather than a fixed count, for coverage planning.
- **Acceleration**: [edge routing and split TCP](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-traffic-acceleration) shorten the round trips between user and edge.
- **TLS offload at the edge** with integrated, free, auto-rotating managed certificates.
- **Native IPv6 and HTTP/2** support end to end.
- **Intelligent routing** across origins with [health-probe](https://learn.microsoft.com/en-us/azure/frontdoor/health-probes) monitoring and automatic global failover.
- **An enhanced [rules engine](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-rules-engine)** with regular expressions and server variables to move routing logic to the edge.
- **A secure perimeter**: built-in Layer 3/4 DDoS protection, a seamlessly attached [WAF](https://learn.microsoft.com/en-us/azure/web-application-firewall/afds/afds-overview) for Layer 7, bot management, and [Private Link](https://learn.microsoft.com/en-us/azure/frontdoor/private-link) to reach origins privately.

If you've read my [Application Gateway post](/posts/2026-04-25-azure-application-gateway/), the mental model is: **Application Gateway is regional Layer 7; Front Door is global Layer 7.** They're complementary, not competitors.

## Standard vs. Premium: Which Tier?

New Front Door deployments use **Standard** or **Premium**. Classic is on a retirement path: new profile creation ended in 2025 and it [retires on March 31, 2027](https://learn.microsoft.com/azure/frontdoor/classic-retirement-faq). Classic managed certificates are no longer supported; certificates renewed before the cutoff were only valid through **April 14, 2026**. Remaining classic deployments need BYOC or migration, not an expectation that managed renewal will resume.

The practical difference comes down to security features. Here's the docs-sourced comparison from the [tier comparison](https://learn.microsoft.com/en-us/azure/frontdoor/standard-premium/tier-comparison):

| Capability                                              | Standard | Premium |
| ------------------------------------------------------- | :------: | :-----: |
| Static + dynamic delivery, caching, compression         |    ✓     |    ✓    |
| Custom domains, managed TLS, bring-your-own cert        |    ✓     |    ✓    |
| Origin load balancing, path-based routing, rules engine |    ✓     |    ✓    |
| Server variables + regex in the rules engine            |    ✓     |    ✓    |
| WebSockets, HTTP/2, IPv4/IPv6 dual stack                |    ✓     |    ✓    |
| Custom WAF rules                                        |    ✓     |    ✓    |
| Geo-filtering, Layer 3/4 DDoS protection                |    ✓     |    ✓    |
| **Microsoft-managed WAF rule set**                      |    —     |    ✓    |
| **Bot protection**                                      |    —     |    ✓    |
| **Private Link connection to origin**                   |    —     |    ✓    |
| **Client certificate authentication (mTLS), GA**        |    —     |    ✓    |
| **Entra JWT authentication policy, public preview**     |    —     |    ✓    |
| Managed identity for origin authentication, preview     |    ✓     |    ✓    |

**Rule of thumb:** choose **Premium** if you need Microsoft-managed WAF rule sets, bot protection, or Private Link to a private origin. Choose **Standard** for content delivery and acceleration where custom WAF rules are enough. You can [upgrade Standard to Premium](https://learn.microsoft.com/en-us/azure/frontdoor/tier-upgrade) later without re-creating the profile; there is no seamless downgrade.

Both tiers support **TLS 1.3 and TLS 1.2** and compress with **gzip and Brotli**.

## Core Concepts: Profiles, Endpoints, Origins, and Routes

Before deploying, it helps to understand how the pieces nest. Front Door Standard/Premium is organized like this:

```
Profile (the Front Door resource + tier)
└── Endpoint (a hostname, e.g. contoso-xxxx.z01.azurefd.net)
    └── Route (matches incoming requests → sends them to an origin group)
        ├── Origin group (a pool of origins + health-probe + load-balancing settings)
        │   ├── Origin (a backend: App Service, Storage, VM, any public host)
        │   └── Origin (another backend for redundancy)
        └── Rule set (optional edge logic applied to the route)
```

- **Profile**: the top-level Front Door resource; it carries the tier (Standard or Premium).
- **[Endpoint](https://learn.microsoft.com/en-us/azure/frontdoor/endpoint)**: a logical grouping of routes with a Front Door–assigned hostname (`*.z01.azurefd.net`). A profile can have many endpoints.
- **[Origin](https://learn.microsoft.com/en-us/azure/frontdoor/origin)**: a backend Front Door pulls content from on a cache miss (App Service, Blob Storage, a VM, or any reachable public host).
- **Origin group**: a set of origins that share health-probe and load-balancing settings; this is where failover and traffic distribution are defined.
- **[Route](https://learn.microsoft.com/en-us/azure/frontdoor/routing-methods)**: the mapping that takes matching requests on an endpoint and forwards them to an origin group.
- **[Rule set](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-rules-engine)**: optional match-and-action logic (rewrites, header changes, caching overrides, and now Edge Action invocations) attached to a route.

## Deploy Azure Front Door, Step by Step

You can stand up Front Door in the portal, the Azure CLI, Bicep/ARM, or PowerShell. I'll show the portal flow and then a full, validated CLI walk-through.

### Option A: The Azure Portal

The portal's **Custom create** flow walks you through the same objects described above:

1. In the portal, search for **Front Door and CDN profiles** and select **Create**.
2. Choose **Custom create** (the guided option that exposes routing and security settings).
3. **Basics**: pick the subscription, resource group, profile name, and **tier** (Standard or Premium).
4. **Endpoint**: add an endpoint; it gets a `*.z01.azurefd.net` hostname.
5. **Origins**: add one or more origin types (App Service, Storage, Custom host), set the **origin host header**, and add them to an **origin group**.
6. **Routing**: create a route that links the endpoint to the origin group, choose supported protocols (HTTP/HTTPS), and enable **HTTPS redirect**.
7. **Security** *(Premium for managed rules)*: attach a WAF policy, then **Review + create**.

After creation it takes a few minutes to propagate globally, then you browse the endpoint hostname to test.

### Option B: The Azure CLI (`az afd`)

This sequence follows the official [Azure CLI quickstart](https://learn.microsoft.com/en-us/azure/frontdoor/create-front-door-cli). Run the multiline commands in **Bash**, for example in Azure Cloud Shell. Create the two regional Web App origins first using that quickstart, and replace the example hostnames with your actual apps; the snippets below create the Front Door configuration, not the apps.

<figure>
  <a href="https://learn.microsoft.com/en-us/azure/frontdoor/create-front-door-cli">
    <img src="https://learn.microsoft.com/en-us/azure/frontdoor/media/quickstart-create-front-door/environment-diagram.png" alt="Diagram of an Azure Front Door deployment with two Web App origins in different regions behind a single Front Door endpoint">
  </a>
  <figcaption>The quickstart topology: one Front Door endpoint in front of two regional Web App origins. Source: Microsoft Learn</figcaption>
</figure>

**1. Resource group and profile.** Use `Premium_AzureFrontDoor` or `Standard_AzureFrontDoor` for the SKU. Managed WAF rules require Premium.

```azurecli
az group create --name myRGFD --location centralus

az afd profile create \
    --profile-name contosoafd \
    --resource-group myRGFD \
    --sku Premium_AzureFrontDoor
```

**2. Endpoint.** A logical grouping of routes with a Front Door–assigned hostname.

```azurecli
az afd endpoint create \
    --resource-group myRGFD \
    --endpoint-name contosofrontend \
    --profile-name contosoafd \
    --enabled-state Enabled
```

**3. Origin group.** This is where health probes and load-balancing samples are defined.

```azurecli
az afd origin-group create \
    --resource-group myRGFD \
    --origin-group-name og \
    --profile-name contosoafd \
    --probe-request-type GET \
    --probe-protocol Http \
    --probe-interval-in-seconds 60 \
    --probe-path / \
    --sample-size 4 \
    --successful-samples-required 3 \
    --additional-latency-in-milliseconds 50
```

**4. Origins.** Add each backend. Note `--origin-host-header`, `--priority`, and `--weight`, all explained in the next section.

```azurecli
az afd origin create \
    --resource-group myRGFD \
    --host-name webappcontoso-01.azurewebsites.net \
    --profile-name contosoafd \
    --origin-group-name og \
    --origin-name contoso1 \
    --origin-host-header webappcontoso-01.azurewebsites.net \
    --priority 1 \
    --weight 1000 \
    --enabled-state Enabled \
    --http-port 80 \
    --https-port 443
```

Repeat for the second origin (`contoso2`, pointing at `webappcontoso-02.azurewebsites.net`).

**5. Route.** Map the endpoint to the origin group and turn on HTTP-to-HTTPS redirect.

```azurecli
az afd route create \
    --resource-group myRGFD \
    --profile-name contosoafd \
    --endpoint-name contosofrontend \
    --forwarding-protocol MatchRequest \
    --route-name route \
    --https-redirect Enabled \
    --origin-group og \
    --supported-protocols Http Https \
    --link-to-default-domain Enabled
```

**6. (Premium) Attach a WAF policy** with managed rules, then bind it to the endpoint with a security policy:

```azurecli
az network front-door waf-policy create \
    --name contosoWAF \
    --resource-group myRGFD \
    --sku Premium_AzureFrontDoor \
    --disabled false \
    --mode Prevention

az network front-door waf-policy managed-rules add \
    --policy-name contosoWAF \
    --resource-group myRGFD \
    --type Microsoft_DefaultRuleSet \
    --action Block \
    --version 2.2

wafPolicyId=$(az network front-door waf-policy show \
    --name contosoWAF --resource-group myRGFD --query id --output tsv)
endpointId=$(az afd endpoint show \
    --endpoint-name contosofrontend --profile-name contosoafd \
    --resource-group myRGFD --query id --output tsv)

az afd security-policy create \
    --resource-group myRGFD \
    --profile-name contosoafd \
    --security-policy-name contososecurity \
    --domains "$endpointId" \
    --waf-policy "$wafPolicyId"
```

Creating a WAF policy alone doesn't protect the endpoint: the **security-policy association** above is required. Add custom domain resource IDs to the association when you onboard them. Get the endpoint hostname with `az afd endpoint show`, then test healthy routing and a controlled origin failure after global propagation.

### Option C: Bicep / ARM / PowerShell

For repeatable, reviewable infrastructure, define the same objects in [Bicep or ARM templates](https://learn.microsoft.com/en-us/azure/frontdoor/create-front-door-bicep) (`Microsoft.Cdn/profiles` and children), or use PowerShell. Front Door integrates with Azure DevOps–friendly tooling across SDKs, the CLI, and templates.

## Key Configuration Options

These are the settings most deployments need to understand; this isn't an exhaustive API reference.

### Origin settings

| Option                       | What it does                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Host name**                | The address of the backend Front Door connects to (e.g. `app.azurewebsites.net`).                                                                                   |
| **Origin host header**       | The `Host` header Front Door sends to the origin. Many PaaS backends (App Service, Storage) route on it, so it usually matches the host name.                       |
| **Priority**                 | Integer **1–5**; lower means higher priority. Drives the *priority* routing method (primary/backup). Multiple origins can share a priority.                         |
| **Weight**                   | Integer **1–1,000** (default **50**); drives *weighted* distribution across origins of equal latency.                                                               |
| **HTTP / HTTPS ports**       | The ports Front Door uses to reach the origin (defaults 80 / 443).                                                                                                  |
| **Private Link** *(Premium)* | Connect to a private origin over [Azure Private Link](https://learn.microsoft.com/en-us/azure/frontdoor/private-link) so the backend never needs a public endpoint. |
| **Enabled state**            | Toggle an origin in or out of rotation without deleting it, handy for maintenance.                                                                                  |

### Origin group: health probes and load balancing

The origin group governs how Front Door decides an origin is healthy and how it spreads traffic. Per the [health probes docs](https://learn.microsoft.com/en-us/azure/frontdoor/health-probes):

| Setting                         | What it does                                                                                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Probe protocol / path**       | HTTP or HTTPS request to a path (e.g. `/`) on each origin. Probes carry a `User-Agent: Edge Health Probe` header.                       |
| **Probe method**                | **HEAD** or **GET**. New profiles default to **HEAD**, which Microsoft recommends to lower origin load and cost.                        |
| **Probe interval**              | How often each Front Door edge probes (default frequency is 30 seconds). A **200 OK** means healthy; anything else counts as a failure. |
| **Sample size**                 | The last *n* probe responses Front Door evaluates per edge.                                                                             |
| **Successful samples required** | How many of those *n* must be healthy for the origin to be considered up.                                                               |
| **Additional latency**          | The latency sensitivity band. Origins within this many milliseconds of the fastest are all eligible for traffic.                        |

If **every** origin in a group fails its probes, Front Door treats them all as unhealthy and distributes traffic round-robin until one recovers.

### Route settings

The route is where request matching and forwarding behavior live:

| Option                  | What it does                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Supported protocols** | Accept HTTP, HTTPS, or both from clients.                                                                                     |
| **HTTPS redirect**      | Automatically 301/308 redirect HTTP to HTTPS; enable it for public sites.                                                     |
| **Forwarding protocol** | How Front Door talks to the origin: `MatchRequest`, `HttpOnly`, or `HttpsOnly`.                                               |
| **Patterns to match**   | The path patterns (e.g. `/*`, `/api/*`) this route handles.                                                                   |
| **Origin group**        | The pool this route forwards matched traffic to.                                                                              |
| **Caching**             | Enable/disable caching, and control query-string behavior (ignore, use, or ignore-specific), compression, and cache duration. |
| **Rule sets**           | Attach one or more rule sets to run edge logic for this route.                                                                |

### Traffic routing methods

Front Door supports **four** routing methods, documented in [Traffic routing methods to origin](https://learn.microsoft.com/en-us/azure/frontdoor/routing-methods). They combine in a single decision flow: available → priority → latency → weight.

<figure>
  <a href="https://learn.microsoft.com/en-us/azure/frontdoor/routing-methods">
    <img src="https://learn.microsoft.com/en-us/azure/frontdoor/media/routing-methods/routing.png" alt="Decision flow diagram showing how Azure Front Door selects origins by health, priority, latency, and weight">
  </a>
  <figcaption>How Front Door selects an origin: healthy origins → highest priority → within the latency band → distributed by weight. Source: Microsoft Learn</figcaption>
</figure>

- **Latency** *(default)*: routes to the origin with the lowest measured network latency within the sensitivity band. Each edge measures independently, so users everywhere get the closest-performing origin. Default latency sensitivity is **0 ms** (always the fastest available).
- **Priority**: a primary/backup pattern. All traffic goes to the highest-priority (lowest-numbered) healthy origins; if they go down, traffic shifts to the next tier. Great for active/standby.
- **Weighted**: distributes traffic by weight ratios (1–1,000, default 50) among origins of equal latency. Ideal for gradual rollouts, cloud migration, and cloud-bursting.
- **Session affinity**: cookie-based stickiness (`ASLBSA` / `ASLBSACORS` cookies) that keeps a user's session on the same origin, useful for stateful apps and authentication flows.

### Rule sets (the rules engine)

The [rules engine](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-rules-engine) lets you run **match conditions → actions** at the edge without touching your app. Conditions can inspect request path, headers, query strings, device type, geography, and [server variables](https://learn.microsoft.com/en-us/azure/frontdoor/rule-set-server-variables); actions can rewrite URLs, add/modify/remove headers, override caching or the origin group, redirect, and **invoke an Edge Action**. Standard and Premium both support server variables and regular expressions here.

### Web Application Firewall (WAF)

Front Door's [WAF](https://learn.microsoft.com/en-us/azure/web-application-firewall/afds/afds-overview) inspects traffic at the edge before it reaches your origin:

- **Managed rule sets** *(Premium)*: Microsoft-maintained rules such as the Default Rule Set and Bot Manager. The CLI example selects DRS 2.2 explicitly; inspect available versions and tune an upgrade before changing a production policy.
- **Custom rules** *(Standard + Premium)*: your own IP allow/block lists, geo-filters, rate limits, and header/query matches. Custom rules evaluate before managed rules.
- **Modes**: **Detection** logs matches without blocking (use it to tune); **Prevention** actively blocks. Start in Detection, then switch to Prevention once you've confirmed no false positives. See [policy settings](https://learn.microsoft.com/en-us/azure/web-application-firewall/afds/waf-front-door-policy-settings). For a deeper WAF walkthrough, see my [Application Gateway WAF post](/posts/2026-05-14-azure-application-gateway-waf/). Many of the same concepts apply.

### Custom domains and TLS

Bring your own domain and secure it with either a **free Front Door–managed certificate** (auto-rotating) or a **bring-your-own certificate** stored in Azure Key Vault. Domain ownership is proven with a DNS TXT record (or prevalidated for Azure PaaS domains), per [Configure HTTPS on a custom domain](https://learn.microsoft.com/en-us/azure/frontdoor/standard-premium/how-to-configure-https-custom-domain).

### Client authentication at the edge

**[Mutual TLS](https://learn.microsoft.com/azure/frontdoor/mutual-tls) is generally available on Premium.** Configure trusted root CAs and the intended validation mode; requiring a certificate without validating it isn't equivalent to full certificate validation. mTLS endpoints can't mix enabled and disabled domains, and caching isn't supported on their routes. Plan a new endpoint/domain rollout to avoid interrupting an existing one.

**[JWT authentication policies](https://learn.microsoft.com/azure/frontdoor/authentication-policy) are in public preview on Premium.** They validate Microsoft Entra ID token signatures, expiry, issuer, and audience at profile, domain, or route scope (route takes precedence). **Log** evaluates without blocking; **Block** rejects invalid/missing tokens with 401. Microsoft doesn't recommend this preview for production. Neither feature removes the need to [protect the origin against direct access](https://learn.microsoft.com/azure/frontdoor/origin-security).

Client authentication and **origin authentication** are separate. If managed identity uses the `Authorization` header for the origin, the JWT policy can use `Proxy-Authorization` for the client's token to avoid a collision.

## Front Door Edge Actions

[Edge Actions](https://learn.microsoft.com/en-us/azure/frontdoor/edge-actions) runs **custom JavaScript at Front Door's edge**. The current guide describes both client-request and client-response invocation points. If the rules engine is "match a condition, take a predefined action," Edge Actions is "run my own code."

> **Known issue, checked November 30, 2026:** Client-response invocations are temporarily unavailable, including for existing actions. Microsoft's target fix date is **December 11, 2026**, not a guarantee of restored availability. Verify the [live notice](https://learn.microsoft.com/azure/frontdoor/edge-actions#high-level-flow-with-edge-actions) before relying on response processing.

<figure>
  <a href="https://learn.microsoft.com/en-us/azure/frontdoor/edge-actions">
    <img src="https://learn.microsoft.com/en-us/azure/frontdoor/media/edge-actions/edge-actions.png" alt="Diagram showing Azure Front Door edge actions running custom logic at the edge">
  </a>
  <figcaption>Edge Actions run custom JavaScript at Front Door's edge PoPs. Source: Microsoft Learn</figcaption>
</figure>

### What it actually is

When you attach an Edge Action to a route (via the rules engine's **Invoke Edge Action** action), a matching request triggers your code inside a lightweight **Hyperlight sandbox** at the edge. The sandbox loads a secure JavaScript runtime, an immutable context object (server variables, the list of healthy origins for the route, the caller's country code, device type, and a timestamp), and your default code version. Your code can then modify the request, serve a cached response, or forward to the origin.

<figure>
  <a href="https://learn.microsoft.com/en-us/azure/frontdoor/edge-actions">
    <img src="https://learn.microsoft.com/en-us/azure/frontdoor/media/edge-actions/client-request-response-flow.png" alt="Azure Front Door flow showing client-request and client-response Edge Action invocation points">
  </a>
  <figcaption>Documented request and response invocation points. Response execution is affected by the temporary issue noted above. Source: Microsoft Learn</figcaption>
</figure>

Documented scenarios include:

- A/B experimentation
- Request and response header manipulation
- Request rejection
- Dynamic origin selection
- URL rewrite
- URL redirect
- JWT token validation

Current limits are **JavaScript only**, **16 KB** code size, **3 versions** per action, **10 ms** execution, and **100 resources** per subscription. If execution times out, Front Door **continues without Edge Action processing**. Don't make this timeout-sensitive code your only authentication or authorization boundary.

In the normal Azure portal, open the Front Door profile's **Settings > Edge actions**, create the action, deploy code, set a default version, then **associate it with a route** and select the invocation point. Creation alone doesn't execute it. Use [Microsoft's configuration steps and samples](https://learn.microsoft.com/azure/frontdoor/edge-actions) rather than the old special preview-portal link.

### Why use it

- **Latency**: edge-local logic avoids an extra application round trip to an origin.
- **Origin offload**: reject bad requests, validate tokens, and answer redirects at the edge so your backend never sees them.
- **Expressiveness**: real code (conditionals, string manipulation, JWT parsing) goes beyond what static rules-engine actions can express.
- **Safe, fast iteration**: versioning plus **execution filters** let you canary a new version to header-tagged requests and switch the default with zero downtime.

### When it comes in handy

- **A/B testing and canary releases**: route a slice of traffic to a variant based on a header or cookie, and shift the default version without redeploying anything.
- **Supplementary edge validation**: reject unwanted requests early, while preserving origin-side authorization and accounting for timeout behavior.
- **Personalization and request shaping**: rewrite URLs or set headers based on the caller's country, device type, or the current time.
- **Dynamic origin selection**: pick an origin at request time from the healthy set, based on your own logic.
- **Security guards**: reject malformed or unwanted requests at the edge as a complement to the WAF.

### Rules engine vs. Edge Actions

Reach for the **rules engine** when a predefined match/action covers your need (simple header rewrites, redirects, caching overrides, geo rules). It's GA and requires no code. Reach for **Edge Actions** when you need real logic: parsing a token, computing a variant assignment, or making a decision that a static rule can't express. In practice they work together: the rules engine is what *invokes* your Edge Action.

## When to Use Azure Front Door

Front Door is the right pick when **all** of these are true:

- Your traffic is **HTTP/HTTPS** (it's a Layer 7 service).
- Your app or content is **internet-facing**.
- You serve users across **multiple regions or globally**, and want edge caching, acceleration, and automatic failover.
- You want a **global WAF** and DDoS protection at the edge.

Here's how it fits against the other Azure load-balancing options (see Microsoft's [load balancing decision guide](https://learn.microsoft.com/en-us/azure/architecture/guide/technology-choices/load-balancing-overview)):

| Scenario                                                               | Right tool                           | Why                                                   |
| ---------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------- |
| Global, internet-facing web app/API needing CDN, edge WAF, failover    | **Azure Front Door**                 | Global Layer 7, edge routing, caching, edge WAF       |
| Internet-facing web app in a **single region** needing WAF/URL routing | **Application Gateway**              | Regional Layer 7, WAF, path-based routing             |
| Global **+** deep per-region Layer 7 processing                        | **Front Door + Application Gateway** | Front Door for global routing; App Gateway per region |
| **Non-HTTP** (TCP/UDP) traffic                                         | **Load Balancer**                    | Layer 4, any TCP/UDP protocol                         |
| **DNS-based** global routing, no TLS termination                       | **Traffic Manager**                  | DNS load balancing only, no proxying                  |

**When *not* to use Front Door:** if your traffic isn't HTTP(S), use [Azure Load Balancer](https://learn.microsoft.com/en-us/azure/load-balancer/load-balancer-overview) or Traffic Manager. If you only need regional Layer 7 with deep per-request inspection, [Application Gateway](/posts/2026-04-25-azure-application-gateway/) is the simpler, cheaper fit.

## Key Takeaways

- Azure Front Door is a **global Layer 7 CDN + load balancer + WAF** that terminates connections at Microsoft's edge and routes to the best origin.
- **Premium** adds managed WAF rules, bot protection, Private Link, and GA mTLS. JWT authentication policies are a separate public preview. Don't build new workloads on *classic*.
- Deployment is a predictable chain: **profile → endpoint → origin group → origins → route** (plus a WAF policy on Premium), and it's fully scriptable with `az afd`.
- Every knob has a job: **priority/weight** shape routing, **health probes** decide origin health, **routes** control matching and caching, **rule sets** run edge logic, and the **WAF** guards the perimeter.
- **Edge Actions** adds custom JavaScript for request shaping and other edge logic. Account for fail-open timeout behavior and the documented client-response outage before relying on it.

## Go Deeper

- [What is Azure Front Door?](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-overview)
- [Create an Azure Front Door using the Azure CLI](https://learn.microsoft.com/en-us/azure/frontdoor/create-front-door-cli)
- [Tier comparison: Standard vs. Premium](https://learn.microsoft.com/en-us/azure/frontdoor/standard-premium/tier-comparison)
- [Traffic routing methods to origin](https://learn.microsoft.com/en-us/azure/frontdoor/routing-methods)
- [Health probes](https://learn.microsoft.com/en-us/azure/frontdoor/health-probes)
- [Rules engine](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-rules-engine)
- [WAF on Azure Front Door](https://learn.microsoft.com/en-us/azure/web-application-firewall/afds/afds-overview)
- [Mutual TLS on Premium](https://learn.microsoft.com/azure/frontdoor/mutual-tls)
- [JWT authentication policy (preview)](https://learn.microsoft.com/azure/frontdoor/authentication-policy)
- [Edge Actions and current limitations](https://learn.microsoft.com/en-us/azure/frontdoor/edge-actions)
