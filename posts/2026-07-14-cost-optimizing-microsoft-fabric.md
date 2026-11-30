---
layout: post.njk
title: "Cost-Optimizing Microsoft Fabric: Capacity, Smoothing, and the Pause Button"
date: 2026-07-14
updated: 2026-11-30
tags: [posts, azure, fabric, finops, cost-management, optimization, capacity, analytics]
category: FinOps
excerpt: "Fabric bills on capacity units, and the levers are unlike anything else on Azure — smoothing, bursting, throttling, surge protection, pause/resume, and reservations. A starting-point guide to sizing your first F SKU for performance without overpaying."
---
<!-- markdownlint-disable -->

# Cost-Optimizing Microsoft Fabric: Capacity, Smoothing, and the Pause Button

This is a deep dive in the [Azure Cost Optimization Playbook](/posts/2026-07-14-azure-cost-optimization-playbook/) series. If you haven't read the hub, start there for the FinOps Inform/Optimize/Operate framing — this post assumes it and gets straight into Fabric.

Microsoft Fabric is one of the easier services on Azure to overspend on, and it's almost always for the same two reasons: someone sized the capacity "to be safe," and someone left a dev capacity running all weekend. Both are avoidable once you understand how Fabric actually bills — which is genuinely different from a VM or a database, so it's worth a few minutes to get right.

> **Revised November 30, 2026.** Fabric now documents both provisioned and on-demand billing models. The capacity advice below applies to provisioned workloads unless stated otherwise. Confirm availability, preview restrictions, and regional pricing in the linked documentation before committing.

---

## How Fabric bills: capacity units, not usage

For a provisioned Fabric capacity, you pick an **F SKU** such as F2, F4, or F64. The number is its **Capacity Units (CUs)**, a shared compute pool for workloads assigned to that capacity. Operations moved to a separately billed on-demand category don't draw from that shared pool.

The crucial part: **the provisioned capacity charge continues while that capacity is active**, even if idle. Separate on-demand, overage, and storage charges can sit on top. Right-sizing and pause scheduling address the provisioned charge, not every meter on the bill.

That leads to the two most important levers in Fabric, which don't really exist anywhere else on Azure: **smoothing** and **pause/resume**.

---

## Smoothing and bursting: why your capacity feels bigger than it is

For provisioned workloads, [smoothing](https://learn.microsoft.com/fabric/enterprise/throttling) spreads **CU consumption for utilization and throttling**, not the price of an individual job. Interactive operations smooth over 5–64 minutes depending on consumption; background operations smooth over 24 hours. On-demand consumption isn't smoothed.

Paired with smoothing is **bursting** — Fabric can temporarily use more compute than the SKU nominally provides, then smooth the CU usage across future timepoints.

Why does this matter for cost? Because it means **a smaller SKU can often handle a workload that looks too big for it**, as long as the demand is uneven (spiky jobs with quiet gaps in between). Smoothing fills the valleys with the peaks. New users routinely oversize because they look at a peak-hour spike and assume they need a SKU that covers it outright. They usually don't. Size for the *smoothed average*, not the instantaneous peak — and let bursting absorb the spikes.

The catch: if you consistently run above your capacity, smoothing runs out of runway, and you hit throttling.

---

## Throttling, surge protection, and the 3x overage trap

When sustained demand exceeds what smoothing can absorb, Fabric applies its [throttling stages](https://learn.microsoft.com/fabric/enterprise/throttling): above **10 minutes of future capacity** it delays new interactive requests by 20 seconds; above **60 minutes** it rejects interactive requests; above **24 hours** it rejects all new requests. In-flight operations can finish. Rejection isn't a guarantee that every workload will queue and retry for you.

You have a few ways out, and they have very different cost consequences:

| Response | What it does | Cost impact |
| --- | --- | --- |
| **Scale up temporarily** | Move to a larger SKU to burn down the carryforward faster | Higher hourly rate while scaled up; often the cleanest fix |
| **Pause / resume** | Settles outstanding usage and resets future consumption, but makes content unavailable | A one-time settlement bill; check downtime before using |
| **Capacity overage** | Eligible excess usage is billed separately to avoid capacity throttling | **3x pay-as-you-go**, with rolling threshold controls |

That last row is the trap. [Capacity overage](https://learn.microsoft.com/fabric/enterprise/capacity-overage-overview) bills eligible excess usage at **three times the pay-as-you-go rate**, not three times a discounted reservation rate. It is **enabled by default on new capacities**, so inspect the creation settings. Its rolling 24-hour threshold isn't a hard cap: periodic evaluation and in-flight work can take charges past it. Overage doesn't increase the SKU's compute resources.

To stop *background* jobs from pushing you into overage in the first place, turn on [surge protection](https://learn.microsoft.com/fabric/enterprise/surge-protection) (available on Fabric F SKUs). It rejects new background jobs above a threshold you set, protecting your interactive users from a runaway batch job. It won't stop in-progress jobs, and it doesn't guarantee interactive requests are never delayed — but it's a cheap guardrail against the exact scenario that generates surprise overage.

---

## Pause and resume: the biggest, most-ignored lever

Fabric capacities can be [paused](https://learn.microsoft.com/fabric/enterprise/pause-resume) to stop ongoing pay-as-you-go capacity compute charges. **Pausing doesn't cancel a reservation commitment or stop storage charges**, and it makes capacity-backed content unavailable. It is a cost lever for suitable idle environments, not free extra capacity or a safe reset for busy production reports.

Think about what that means for non-production capacities. A dev or test F SKU that only gets used during business hours is idle roughly 75% of the week. Pause it nights and weekends and you've cut its bill by that much — no re-architecting, no SKU change, just turning it off.

Two things to understand before you lean on it:

1. **Pausing triggers a settlement.** When you pause, Fabric sums up any remaining smoothed operations and cumulative overages and bills them as a one-time event. That's why you'll sometimes see a utilization spike right at pause — it's the smoothed backlog being settled, not a bug. It's also why pausing *clears throttling* instantly.
2. **It needs the right permission.** Pausing and resuming require the `Microsoft.Fabric/capacities/suspend/action` and `.../resume/action` RBAC operations. Grant them to whoever (or whatever automation) manages the schedule.

Don't do this by hand. Automate it — which brings us to the operate phase.

---

## Optimize: right-size, scale, and the standby trick

Before you reach for pause scheduling and reservations, get the size right. Microsoft's [manage high compute usage guidance](https://learn.microsoft.com/fabric/enterprise/optimize-capacity) lays out three moves, in order of preference:

1. **Optimize** — reduce the work itself. Set Power BI query timeouts and row limits, tune Spark workspace settings, and limit operation size so a single runaway query can't dominate the capacity. Cheapest fix; always try it first.
2. **Scale up** — move to a larger SKU when the *whole* capacity is genuinely undersized for sustained demand.
3. **Scale out** — distribute workloads across multiple capacities so a heavy workload doesn't starve everything else.

A standby capacity can help with a planned spike: create it, pause it, and resume it when needed. Pausing stops its ongoing pay-as-you-go compute meter, not storage or a reservation commitment. Workspaces must be assigned to use it; a second capacity doesn't automatically add CUs to the first.

For critical reports, consider **workload isolation** so experimental jobs don't consume their provisioned pool. A dedicated capacity reduces contention; it doesn't prevent throttling if that dedicated workload itself is oversized.

---

## Offload the heavy workload: On-demand Billing for Apache Spark

Microsoft now calls this **On-demand Billing for Apache Spark**. It has its own configuration and meter; don't confuse it with the broader category-based on-demand preview below.

With [On-demand Billing for Apache Spark](https://learn.microsoft.com/fabric/data-engineering/autoscale-billing-for-spark-overview), opted-in Spark jobs stop drawing from shared capacity and use separately billed serverless compute. This avoids shared-CU contention; it doesn't eliminate the existing capacity or storage bill.

Instead of scaling the whole capacity for a bursty nightly job, you can offload Spark and set a **maximum CU limit** for concurrency. That's a quota-like compute limit, not a monthly spending cap. Jobs don't fall back to shared Fabric capacity when the limit is reached.

A few specifics that matter:

- **F2 and above only** — not P-SKUs, not trial capacities — and you must be a Fabric Capacity Administrator to enable it.
- **No bursting or smoothing under autoscale.** Interactive Spark jobs throttle when the CU limit is hit; background jobs queue. The predictability is the trade-off.
- **Track spend in Azure Cost Analysis** under the `Autoscale for Spark Capacity Usage CU` meter — it bills on the subscription, separate from your capacity.

It isn't automatically cheaper. A steady, well-packed Spark workload can still be cheaper on reserved capacity — Microsoft's [Spark capacity planning guidance](https://learn.microsoft.com/fabric/data-engineering/spark-best-practices-capacity-planning) notes a reservation runs roughly 40% below pay-as-you-go. But for **bursty or unpredictable Spark**, paying only for runtime beats paying 24/7 for a capacity sized to survive the peaks. It's the same "provision less, pay for what you run" idea, aimed at the one workload that breaks capacity sizing hardest.

## New: category-based on-demand billing and F0 (preview)

[On-demand billing](https://learn.microsoft.com/fabric/enterprise/on-demand-billing) adds two choices: enable supported billing categories on an **F2-or-higher** capacity for a hybrid model, or use **F0** with zero provisioned CUs and consumption-based charges. F0 has no upfront capacity charge; it isn't a free-use tier.

Enabled categories run outside the shared capacity compute limit and bill through separate meters. Other workloads on a hybrid capacity still use provisioned CUs and smoothing. Each category has a rolling 24-hour spend limit and quota, but the limit **isn't a hard billing cap**: evaluation happens periodically and running operations can finish and bill. On-demand billing isn't supported on trial capacities, and pausing a capacity pauses its on-demand categories too. Check category/region availability before treating this preview as a production cost plan.

---

## Capacity reservations: the commitment discount

Once you know your steady-state baseline, stop paying pay-as-you-go for it. [Fabric capacity reservations](https://learn.microsoft.com/azure/cost-management-billing/reservations/fabric-capacity) let you commit to a quantity of CUs in a region for **one or three years** in exchange for a discount off the pay-as-you-go rate. A few things that trip people up:

- **The discount applies hourly, and unused reserved CUs don't carry over.** If you reserve 64 CUs but only run workloads for part of the hour, you don't get the full benefit for that hour. Reserve the baseline you *actually run continuously*, not your peak.
- **It covers Fabric capacity only** — not the OneLake storage or networking charges associated with your Fabric usage. Those stay pay-as-you-go.
- **It matches automatically.** Buy a 64-CU reservation and deploy an F64, and you simply pay the reservation price. Deploy less than you reserved and the extra is wasted; deploy more and the overage bills pay-as-you-go.
- **You can exchange a Synapse reservation for a Fabric one** if you're migrating off dedicated SQL pools — a nice detail if you're mid-transition.

The order of operations matters: **right-size, prove the baseline is stable, *then* reserve.** Reserving an oversized capacity just locks in the waste for a year.

---

## The meters hiding outside the SKU

The reservation covers capacity — but two costs live *outside* the CU model, and new users miss them because they assume the F SKU pays for everything.

- **OneLake storage is billed separately.** Your lakehouse and warehouse data sits in [OneLake](https://learn.microsoft.com/fabric/onelake/onelake-consumption), billed pay-as-you-go per GB, and it **does not consume CUs.** Pausing the capacity stops compute charges, but your stored data keeps billing regardless. Storage is usually small next to compute — but it's a line item that survives every pause, so lifecycle-manage it like any other storage (the [Storage post](/posts/2026-07-14-cost-optimizing-azure-storage/) covers how in depth).
- **Mirroring has a free allowance — with a pause gotcha.** [Mirroring](https://learn.microsoft.com/fabric/mirroring/overview#cost-of-mirroring) a database into OneLake is free for both the replication compute and the storage, **up to one free terabyte per CU you purchased** — an F64 gets 64 free TB. But two caveats bite: querying that mirrored data (via SQL, Power BI, or Spark) consumes capacity like any other workload, and the free storage allowance **stops applying when the capacity is paused** — a paused capacity begins billing for mirrored storage. So the pause-nights-and-weekends trick that's free for compute isn't entirely free if you're leaning on large mirrored datasets. Worth knowing before you schedule aggressive pausing on a capacity that mirrors terabytes.

---

## Operate: automate the schedule

Everything above decays if it depends on someone remembering to click "pause" on Friday evening. Make it run itself:

- **Schedule pause/resume and resizes** with the [Fabric CLI](https://learn.microsoft.com/fabric/enterprise/scale-capacity) or an automation runbook. A common pattern: scale up before the nightly batch window, scale down after; pause dev capacities outside business hours. This is the single highest-ROI automation in Fabric.
- **Set utilization notifications** to detect chronic overload and optimize or resize. Buying a reservation alone only discounts billing; it doesn't add compute or fix throttling.
- **Watch the [Fabric Capacity Metrics app](https://learn.microsoft.com/fabric/enterprise/metrics-app).** It's how you turn "the capacity feels busy" into actual numbers — which workloads consume which CUs, when the peaks land, and whether smoothing is keeping up. It also gives you the showback data to tell teams what their workloads actually cost.

Map it back to the cycle: **Inform** with the Metrics app and notifications, **Optimize** by right-sizing and reserving, **Operate** by automating the schedule so the savings hold without anyone thinking about it.

---

## To Sum it up

For provisioned workloads, right-size using smoothed consumption, schedule pauses where downtime is acceptable, and reserve only the stable baseline. Separately track storage, Spark on-demand, category-based on-demand, and overage meters. Preview F0 and hybrid billing add flexibility, but neither a spend threshold nor the pause button guarantees a zero bill.

Get the size right, automate the on/off schedule, reserve the baseline, and Fabric stops being the surprise line on your bill.

Next in the series: [Cost-Optimizing Microsoft Foundry](/posts/2026-07-14-cost-optimizing-azure-ai-foundry/), where the pay-as-you-go-versus-provisioned decision looks similar but the units — tokens and PTUs — behave nothing like capacity units.

---

## References

- [On-demand billing in Microsoft Fabric (preview)](https://learn.microsoft.com/fabric/enterprise/on-demand-billing)
- [Capacity overage overview](https://learn.microsoft.com/fabric/enterprise/capacity-overage-overview)
- [Pause and resume your capacity](https://learn.microsoft.com/fabric/enterprise/pause-resume)
- [Understand your Fabric capacity throttling](https://learn.microsoft.com/fabric/enterprise/throttling)
- [Surge protection](https://learn.microsoft.com/fabric/enterprise/surge-protection)
- [Manage high compute usage and reduce throttling](https://learn.microsoft.com/fabric/enterprise/optimize-capacity)
- [Scale your capacity](https://learn.microsoft.com/fabric/enterprise/scale-capacity)
- [Save costs with Microsoft Fabric Capacity reservations](https://learn.microsoft.com/azure/cost-management-billing/reservations/fabric-capacity)
- [On-demand Billing for Apache Spark](https://learn.microsoft.com/fabric/data-engineering/autoscale-billing-for-spark-overview)
- [OneLake compute and storage consumption](https://learn.microsoft.com/fabric/onelake/onelake-consumption)
- [Cost of mirroring in Fabric](https://learn.microsoft.com/fabric/mirroring/overview#cost-of-mirroring)
- [Fabric Capacity Metrics app](https://learn.microsoft.com/fabric/enterprise/metrics-app)

*Part of the [Azure Cost Optimization Playbook](/posts/2026-07-14-azure-cost-optimization-playbook/) series.*
