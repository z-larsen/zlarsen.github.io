---
layout: post.njk
title: "FinOps Explorer: Azure Cost Scans and Pre-Credit Forecasting"
date: 2026-04-16
updated: 2026-11-30
tags: [posts, azure, finops, cost-management, powershell, tools, cli]
category: Tools
tool: true
excerpt: "The public FinOps Explorer preview brings Azure cost scans, local reports, and pre-credit workload forecasting to a PowerShell terminal. What this standalone snapshot supports, where its data comes from, and the limitations to check before trusting a result."
---

# FinOps Explorer: Azure Cost Scans and Pre-Credit Forecasting

I built this tool to reduce the manual work at the start of a FinOps review: assembling cost history, checking tagging, and finding optimization candidates across subscriptions. The public project is now **[FinOps Explorer](https://github.com/z-larsen/FinOps-Explorer)**, a standalone PowerShell terminal UI preview.

**This is an unofficial development snapshot, not an official Microsoft release or a production-supported FinOps service.** This article describes the public repository reviewed on November 30, 2026. Its README was updated November 23, and the runtime identifies itself as `v15.0-dev-wip.20261001.1`. Loading the code isn't evidence that every scan works against your Azure environment.

<figure>
  <img src="/assets/img/posts/azure-finops-multitool/finops-explorer-startup.png" alt="FinOps Explorer terminal start screen offering cost scans or pre-credit forecast and workload growth" loading="lazy">
  <figcaption>The current public terminal preview, with separate scan and forecast workflows. Source: <a href="https://github.com/z-larsen/FinOps-Explorer/blob/main/docs/images/finops-multitool-startup.png">FinOps Explorer repository</a>.</figcaption>
</figure>

The old article described a Windows GUI, MCP server, and scheduled Azure Function as a downloadable product family. Those aren't what this standalone public snapshot ships. The documented launch path is **Windows with PowerShell 7**; Linux, macOS, and Cloud Shell aren't verified by the public release.

## What You Can Do

The Explorer workflow reads Azure inventory and cost data and produces local reports. Depending on the selected source and permissions, its scans cover cost trends, tagging, Advisor recommendations, idle or orphaned resources, budgets, and commitment information.

The separate forecast workflow projects fiscal-year **pre-credit cost** and shows which workloads drive growth. It isn't the same thing as displaying Azure Cost Management's built-in forecast.

Treat optimization findings as candidates for review, not instructions to delete resources or buy reservations. A low CPU average doesn't prove a VM is safe to stop, and missing billing access isn't a zero balance.

## Where the Data Comes From

Choose and verify the source before interpreting a report:

| Source | Current public preview behavior |
| --- | --- |
| **FinOps hub with a KQL endpoint** | Queries an ADX or compatible Fabric endpoint exposing the expected `Costs` schema. Cost summaries run server-side. Configure the query URI, database, and access explicitly; Fabric isn't automatically discovered. |
| **Storage-only hub** | Reads supported hub data into memory. Intended for smaller datasets; use Kusto for larger histories. |
| **Ordinary Cost Management exports** | Explorer scans accept CSV/CSV.gz **ActualCost** or FOCUS **BilledCost** data in Azure Storage. Ordinary Parquet, amortized/usage-only data, and arbitrary local files aren't interchangeable inputs. |
| **Live APIs** | An explicit source choice. Coverage depends on your agreement, scope, permissions, and throttling. Inventory and metrics can still require live APIs when cost history comes from exports. |

**An explicitly selected export or hub that fails doesn't silently become a live Cost Management scan.** Inspect the reported source, date range, subscription coverage, skipped scans, and errors. Export mode defaults to a supported subset of scans; budget and commitment reads can require a separate live-API opt-in.

The Explorer CSV reader has a **512 MB uncompressed limit per part**. A compressed file's download size isn't its memory footprint. Microsoft's [Cost Management export guidance](https://learn.microsoft.com/azure/cost-management-billing/costs/tutorial-export-acm-data) explains the upstream formats and schedules; the [FinOps hubs overview](https://learn.microsoft.com/cloud-computing/finops/toolkit/hubs/finops-hubs-overview) explains the normalized hub architecture.

## Getting Started

Download or clone the [public repository](https://github.com/z-larsen/FinOps-Explorer) into a local development folder, review its current README, and install the listed prerequisites, including **PowerShell 7**, `Az.Accounts`, `Az.ResourceGraph`, and `Az.Storage`.

From that extracted folder, use a PowerShell 7 session:

```powershell
. .\Public\Start-FinOpsExplorer.ps1
Start-FinOpsExplorer
```

The leading dot and space **dot-source** the function before calling it. Launching the file with `-File` alone only loads the function definition; it doesn't start the interactive UI.

Start with a small test scope. Confirm the cloud, tenant, account, subscriptions, source, and history window. Resource Reader access alone doesn't grant Cost Management billing access, storage data-plane access, or Kusto database access. Use Microsoft's [Cost Management access guidance](https://learn.microsoft.com/azure/cost-management-billing/costs/assign-access-acm-data) and the project's source-specific prerequisites to obtain only the access needed.

For unattended scans, authenticate first and provide explicit scope and source arguments from the current README. Don't assume an interactive tenant picker or an expired cached sign-in can work in a scheduled process.

## Pre-Credit Forecast and Workload Growth

Choose **Pre-credit forecast and workload growth** on the startup screen, or launch it directly:

```powershell
. .\Public\Start-FinOpsForecast.ps1
Start-FinOpsForecast
```

The forecast combines actuals to date with the rest of the fiscal year as a central estimate and sensitivity range. It supports EA, MCA, and FOCUS actual-cost history, including reviewed joins across an EA-to-MCA migration. Amounts are before Azure credits and prepayment; Marketplace and tax are excluded by default.

Its source choices differ from the scanner: it can use supported exports, including a local copy of an export container, or request temporary **ActualCost reports through the Cost Details API** for EA/MCA billing or subscription scopes. It can also accept manually entered monthly totals. A live history read can take hours across many subscriptions; review the guided time estimate before starting.

With **3–11 complete months**, results are **Preliminary** and aren't saved as a frozen forecast vintage. With **12 or more**, a forecast can become **Ready** after all required checks pass. Ambiguous months, price-agreement changes, recurring purchases, and commitment renewals need explicit review. These are tool-specific readiness rules, not a guarantee of prediction accuracy.

The workflow reads Azure data; live retrieval also requests generation of a temporary Cost Management report. It doesn't create exports, change permissions, or provision infrastructure. See the [forecast usage guide](https://github.com/z-larsen/FinOps-Explorer/blob/main/docs/forecast.md) for supported inputs and assumptions.

## Reports, Privacy, and Limitations

Explorer writes `FinOpsReport.html`, per-scan CSVs, and `ScanSummary.txt` to a timestamped directory under `FinOpsToolkit\Explorer\Reports` in the user's local application data by default. Forecast workspaces separately retain settings, cached cost history, review decisions, and saved vintages.

**Reports can contain customer information:** tenant/subscription IDs, resource names, tags, billing information, and costs. Keep them outside Git repositories, network shares, and OneDrive or other synced folders. Don't publish unredacted screenshots or attach raw reports to public issues.

Inspect scan status and source coverage before relying on any total or KPI. Missing data isn't zero, and potential savings aren't realized savings. The forecast's synthetic tests don't establish live Azure compatibility, and the runtime snapshot doesn't include a complete automated Azure scan test suite.

## Where It Fits

Explorer is a practical review aid, not a replacement for Azure Cost Management, the Microsoft FinOps toolkit, or a governed reporting platform. Use the [FinOps hub setup guide](/posts/2026-06-18-finops-hub-setup/) for larger cost histories and server-side queries, then use Explorer for scoped reviews where the supported data and access fit.

For downloads and behavior changes, the [public README](https://github.com/z-larsen/FinOps-Explorer#readme) is the source of truth. Microsoft's documentation below covers the Azure services it reads, not an endorsement or support commitment for this tool.

## References

- [FinOps Explorer public preview and prerequisites](https://github.com/z-larsen/FinOps-Explorer)
- [Export Cost Management data](https://learn.microsoft.com/azure/cost-management-billing/costs/tutorial-export-acm-data)
- [Assign access to Cost Management data](https://learn.microsoft.com/azure/cost-management-billing/costs/assign-access-acm-data)
- [FinOps hubs overview](https://learn.microsoft.com/cloud-computing/finops/toolkit/hubs/finops-hubs-overview)
- [Set up Microsoft Fabric for FinOps hubs](https://learn.microsoft.com/cloud-computing/finops/toolkit/hubs/deploy#optional-set-up-microsoft-fabric)
