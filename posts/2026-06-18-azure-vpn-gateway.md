---
layout: post.njk
title: "Azure VPN Gateway: Setup and Best Practices"
date: 2026-06-18
updated: 2026-11-30
tags: [posts, azure, networking, vpn-gateway, hybrid-connectivity, ipsec]
category: Networking
excerpt: "VPN Gateway is how you connect on-premises networks and remote users to Azure over encrypted IPsec tunnels. This post covers the connection types, SKUs, and components, walks through a site-to-site setup, and lays out the best practices that keep the tunnel up."
---

# Azure VPN Gateway: Setup and Best Practices

A VPN gateway is the most common way to get private, encrypted connectivity into Azure without paying for a dedicated circuit. It terminates IPsec tunnels from your on-premises firewall, secures remote workers connecting from laptops, and links virtual networks together. This post covers what it is, the choices you have to make up front, how to stand one up, and the practices that keep it reliable.

## What Is Azure VPN Gateway?

A VPN gateway is a specific type of **virtual network gateway** (gateway type `Vpn`) that sends encrypted traffic between an Azure virtual network and another location over the public internet. Each virtual network can have only one VPN gateway, and every connection through that gateway shares its bandwidth.

Under the hood it's two or more managed gateway VM instances that Azure deploys into a dedicated subnet in your virtual network. You don't see or manage those VMs; you just pick a SKU and Azure handles the rest. Those instances terminate the IPsec/IKE tunnels and route traffic between your VNet and the remote side.

There are three connection topologies, and most real deployments combine them.

### Site-to-Site (S2S)

A site-to-site connection is an IPsec/IKE tunnel between your VPN gateway and an on-premises VPN device that has a public IP. This is the classic hybrid pattern: your datacenter or branch office talks to Azure as if it were just another network segment.

<figure>
  <img src="https://learn.microsoft.com/en-us/azure/vpn-gateway/media/tutorial-site-to-site-portal/diagram.png" alt="Diagram of a site-to-site VPN Gateway connection between an on-premises VPN device and an Azure virtual network gateway over an IPsec tunnel">
  <figcaption>A site-to-site connection links an on-premises VPN device to the Azure VPN gateway over an encrypted IPsec/IKE tunnel. Source: Microsoft Learn</figcaption>
</figure>

You can run more than one site-to-site connection from the same gateway to connect multiple branches; this is called a **multi-site** configuration. Multi-site requires a route-based VPN type because each site needs its own tunnel sharing the gateway's bandwidth.

### Point-to-Site (P2S)

A point-to-site connection secures an individual client machine, a laptop, a desktop, connecting to your VNet from anywhere. There's no on-premises VPN device and no public IP required on the client side; the user starts the connection from a VPN client. This is the right tool for remote workers and small numbers of ad-hoc connections.

<figure>
  <img src="https://learn.microsoft.com/en-us/azure/vpn-gateway/media/vpn-gateway-howto-point-to-site-rm-ps/point-to-site-diagram.png" alt="Diagram of point-to-site VPN connections from individual client computers to an Azure virtual network gateway">
  <figcaption>Point-to-site connects individual clients directly to the VNet, no on-premises device needed. Source: Microsoft Learn</figcaption>
</figure>

Point-to-site supports three tunnel protocols and three authentication methods:

|                      | Options                                                |
| -------------------- | ------------------------------------------------------ |
| **Tunnel protocols** | OpenVPN (TLS), IKEv2 (IPsec); SSTP is retiring |
| **Authentication**   | Certificate, Microsoft Entra ID, RADIUS                |

OpenVPN and SSTP ride over TCP 443, so they sail through most firewalls. IKEv2 uses UDP 500/4500 and IP protocol 50, which restrictive firewalls sometimes block.

**SSTP retirement:** Enabling SSTP is no longer supported as of **August 31, 2026**. Existing SSTP connections stop working after **March 31, 2027**. Migrate to IKEv2 or OpenVPN and redistribute client profiles. IKEv2 can be added alongside SSTP for a staged migration; OpenVPN and SSTP can't coexist on one gateway. The Basic gateway SKU has supported IKEv2 since November 2025, so it isn't SSTP-only. See Microsoft's [SSTP migration guide](https://learn.microsoft.com/azure/vpn-gateway/ikev2-openvpn-from-sstp).

### VNet-to-VNet

A VNet-to-VNet connection joins two virtual networks over an IPsec tunnel, even across regions or subscriptions. It works just like a site-to-site connection, except both ends are Azure VPN gateways. For most same-region VNet connectivity, **virtual network peering** is simpler and faster because it doesn't need a gateway at all, but VNet-to-VNet is useful when you want an encrypted tunnel or are bridging it into a wider cross-premises topology.

<figure>
  <img src="https://learn.microsoft.com/en-us/azure/vpn-gateway/media/vpn-gateway-howto-vnet-vnet-resource-manager-portal/vnet-vnet-diagram.png" alt="Diagram of a VNet-to-VNet VPN connection between two Azure virtual networks">
  <figcaption>VNet-to-VNet links two Azure virtual networks over an IPsec tunnel, across regions or subscriptions. Source: Microsoft Learn</figcaption>
</figure>

### Coexistence with ExpressRoute

You can run a site-to-site VPN alongside [ExpressRoute](/posts/2026-01-06-azure-expressroute/) on the same VNet, typically as an encrypted failover path for the private circuit. This needs two separate virtual network gateways on the VNet, one of type `Vpn` and one of type `ExpressRoute`.

## Route-Based vs. Policy-Based

Before you pick a SKU, decide on the VPN type. There are two, and the choice is mostly made for you.

|                | Route-Based                    | Policy-Based                              |
| -------------- | ------------------------------ | ----------------------------------------- |
| Platform       | Modern (recommended)           | Legacy                                    |
| IKE version    | IKEv2 (and IKEv1 on most SKUs) | IKEv1 only                                |
| Tunnels        | Many                           | One S2S tunnel only                       |
| Point-to-site  | Supported                      | Not supported                             |
| Active-active  | Supported                      | Not supported                             |
| Portal support | Yes                            | No — PowerShell/CLI only (since Oct 2023) |

**Use route-based.** It's the default, it supports multiple connections, point-to-site, and active-active, and it's the only type available in the portal. Policy-based gateways exist only on the Basic SKU for older devices that can't do anything else, and you can't convert a policy-based gateway to route-based later, you'd have to delete and rebuild it.

## Choosing a SKU

VPN Gateway SKUs differ in throughput, tunnel counts, and features. For production, choose the **AZ family** (VpnGw1AZ through VpnGw5AZ), which supports [zone redundancy](https://learn.microsoft.com/en-us/azure/vpn-gateway/about-zone-redundant-vnet-gateways) in eligible regions. New non-AZ VpnGw1–5 gateways have been unavailable since November 1, 2025. Microsoft's [consolidation guide](https://learn.microsoft.com/en-us/azure/vpn-gateway/gateway-sku-consolidation) schedules deprecation after September 2026 but says existing gateways remain supported until migrated; verify your gateway rather than assuming a fleet-wide migration has finished.

| SKU            | Aggregate throughput benchmark | Max S2S/VNet tunnels | Max P2S connections (IKEv2/OpenVPN) | Zone-redundant |
| -------------- | ------------------------------ | -------------------- | ----------------------------------- | -------------- |
| **Basic**      | 100 Mbps                       | 10                   | IKEv2 supported; no OpenVPN         | No             |
| **VpnGw1AZ**   | 650 Mbps                       | 30                   | 250                                 | Yes            |
| **VpnGw2AZ**   | 1.25 Gbps                      | 30                   | 500                                 | Yes            |
| **VpnGw3AZ**   | 2.5 Gbps                       | 30                   | 1,000                               | Yes            |
| **VpnGw4AZ**   | 5 Gbps                         | 100                  | 5,000                               | Yes            |
| **VpnGw5AZ**   | 10 Gbps                        | 100                  | 10,000                              | Yes            |

A few things to know:

- **Basic isn't retiring with the non-AZ VpnGw1–5 family.** It has limited features, including no active-active, BGP, zone redundancy, or OpenVPN. Use IKEv2 for Basic P2S connections and an AZ SKU for resilient production deployments. Moving from Basic to the VpnGw family requires a rebuild.
- **Use AZ SKUs for production.** Zone redundancy applies in regions with availability-zone support; AZ SKUs can also be deployed regionally elsewhere. Remaining non-AZ VpnGw1–5 gateways can reject configuration changes until migrated. Check the actual SKU and follow the [SKU consolidation and upgrade guidance](https://learn.microsoft.com/azure/vpn-gateway/gateway-sku-consolidation), rather than assuming automatic migration has finished.
- **Legacy Standard/High Performance SKUs have a separate migration path.** Follow the [legacy SKU guidance](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-skus-legacy), including the public IP migration requirements. The Basic gateway SKU itself isn't retiring; don't apply a legacy VpnGw migration command to it blindly.
- **Generation 1 isn't retiring.** Gateways already using Standard public IPs are scheduled for a service-managed Generation 2 upgrade around the end of March 2027; no separate generation migration is required.
- **Throughput figures are an aggregate benchmark, not a guarantee.** They're measured between VNets in the same region under ideal conditions, not a guaranteed cross-internet rate. Real throughput depends on your on-premises device, the encryption algorithm, and internet quality. GCMAES256 gives the best performance.

For exact pricing, see the [VPN Gateway pricing page](https://azure.microsoft.com/pricing/details/vpn-gateway/) — you pay an hourly rate for the gateway plus egress data transfer.

## Active-Active vs. Active-Standby

A VPN gateway is always two instances. The question is whether the second one carries traffic or just waits.

In **active-standby** mode (the default), only one instance handles connections. If it goes down for maintenance or fails, the standby takes over, but that failover causes a brief interruption for site-to-site and VNet-to-VNet, and **disconnects all point-to-site clients**, who then have to reconnect.

In **active-active** mode, both instances are live. Each gets its own public IP and establishes its own tunnel to your on-premises device. If one instance fails, its tunnel drops while the other can continue carrying traffic. Configure and test both tunnels; active-active isn't a guarantee that every connection survives maintenance without interruption.

<figure>
  <img src="https://learn.microsoft.com/en-us/azure/vpn-gateway/media/vpn-gateway-highlyavailable/active-active.png" alt="Diagram of an active-active VPN gateway with two instances, each with its own public IP, building two tunnels to one on-premises VPN device">
  <figcaption>In active-active mode, both instances build tunnels to the on-premises device, providing a surviving path when one instance is unavailable. Source: Microsoft Learn</figcaption>
</figure>

**Enable active-active for any production gateway.** The only caveat is that your on-premises VPN device must be configured to accept two tunnels (one per gateway public IP). If your device doesn't support it, check with the vendor before assuming you can't.

## The Components You'll Create

Standing up a site-to-site VPN means creating several resources that fit together:

| Resource                    | Purpose                                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------------- |
| **GatewaySubnet**           | A dedicated subnet named exactly `GatewaySubnet` where Azure places the gateway instances.                |
| **Virtual network gateway** | The VPN gateway itself (type `Vpn`), with its SKU and active-active setting.                              |
| **Public IP address(es)**   | One Standard, zone-redundant public IP per instance (two for active-active).                              |
| **Local network gateway**   | Represents the on-premises side, holds its public IP and the on-premises address ranges (or BGP peer IP). |
| **Connection**              | Ties the virtual network gateway to the local network gateway and carries the shared key.                 |
| **On-premises VPN device**  | Your firewall or router, configured to match the Azure side.                                              |

The **GatewaySubnet** has rules of its own:

- It must be named `GatewaySubnet` exactly, Azure looks for that name.
- Don't deploy anything else into it, and don't attach a network security group or custom route table that could break the control-plane traffic the gateway needs.
- Size it `/26` (recommended), with `/27` as the practical minimum. A `/26` leaves room for active-active, BGP, and future ExpressRoute coexistence without renumbering.

## Setting Up a Site-to-Site VPN

The walkthrough below follows the [official Microsoft tutorial](https://learn.microsoft.com/en-us/azure/vpn-gateway/tutorial-site-to-site-portal). By the end you'll have a route-based, active-active, zone-redundant gateway connected to an on-premises device.

1. **Create or pick a virtual network**, then add the gateway subnet. In the VNet, go to **Subnets** > **+ Gateway subnet**, and give it a `/26` range. There's only ever one gateway subnet per VNet, and it must be named `GatewaySubnet`.

2. **Create the virtual network gateway.** Search the portal for **Virtual network gateways** > **+ Create**, then set:
   - **Gateway type**: VPN
   - **SKU**: a VpnGw_AZ SKU (e.g. **VpnGw2AZ**) for production
   - **Generation**: Generation2
   - **Virtual network**: the one with your GatewaySubnet
   - **Availability zone**: Zone-redundant
   - **Enable active-active mode**: Enabled (this prompts you to create a second public IP)
   - **Public IP address**: create new, Standard SKU, zone-redundant
   - **Configure BGP**: enable it if you run dynamic routing; the default ASN is 65515

   Deploying the gateway takes a while, often 30–45 minutes. This is normal.

   <figure>
     <img src="/assets/img/posts/vpn-gateway/create-gateway-basics-1.png" alt="Azure portal Create virtual network gateway Basics tab showing project details, instance name and region, gateway type set to VPN, SKU VpnGw3AZ, virtual network selection, and the public IP address section with active-active mode enabled">
     <figcaption>The Basics tab of Create virtual network gateway: project details, instance details, gateway configuration, and the first public IP. Active-active mode is enabled, which reveals the second public IP section.</figcaption>
   </figure>

   <figure>
     <img src="/assets/img/posts/vpn-gateway/create-gateway-basics-2.png" alt="Lower half of the Create virtual network gateway Basics tab showing the second public IP name, Configure BGP enabled with autonomous system number 65515, custom APIPA BGP peer address fields, and Key Vault access authentication option disabled">
     <figcaption>Scrolling down the same tab: the second public IP, BGP configuration with the default ASN 65515, optional custom APIPA addresses, and the preview Key Vault access option.</figcaption>
   </figure>

3. **Create the local network gateway.** This object represents your on-premises VPN device. Provide its **public IP address** and the **on-premises address space(s)** you want to reach from Azure. If you're using BGP, enter the peer's ASN and BGP IP instead of static routes.

4. **Create the connection.** From the virtual network gateway, go to **Connections** > **+ Add**, choose **Site-to-site (IPsec)**, select the local network gateway, and set a **shared key (PSK)**. This same key goes on your on-premises device.

5. **Configure the on-premises device.** Download the device configuration sample from the gateway if your vendor is supported, and set the matching IKE/IPsec parameters and shared key. For active-active, configure your device to build two tunnels, one to each gateway public IP.

6. **Verify the tunnel.** Back on the connection, the status should move to **Connected**. Test reachability across the tunnel, and check **Insights** / metrics on the gateway to confirm traffic is flowing.

For BGP, forced tunneling, certificate-based S2S, or point-to-site setup, the tutorial links out to the specific guides for each.

## Best Practices

These are the choices that separate a tunnel that quietly works from one you're constantly babysitting.

- **Use a route-based VPN type.** It unlocks multiple connections, point-to-site, active-active, and IKEv2. Only fall back to policy-based for legacy devices that genuinely require it.
- **Deploy an AZ SKU with zone redundancy where supported.** Verify remaining non-AZ VpnGw1–5 gateways and complete the appropriate SKU/public IP migration using the current guidance.
- **Enable and test active-active mode.** It gives site-to-site traffic a second tunnel during instance failure or maintenance. Make sure your on-premises device terminates and routes over both tunnels.
- **Use Standard, zone-redundant public IPs.** Basic public IPs are being retired; Standard zone-redundant IPs are the supported, resilient choice and a prerequisite for the AZ SKUs.
- **Right-size the gateway subnet at `/26` (recommended), `/27` minimum.** It costs you nothing extra and saves a painful renumbering exercise when you later add BGP or ExpressRoute coexistence.
- **Use BGP for multi-connection and failover designs.** Dynamic routing automatically learns and withdraws routes, which is far cleaner than maintaining static address lists across many sites, and it's required for some highly available topologies.
- **Prefer GCMAES256 for IPsec.** It delivers the best measured throughput and strong security; match a custom IPsec/IKE policy on both ends if you need to lock down the cipher suite.
- **Monitor the gateway with Azure Monitor.** Track tunnel ingress/egress, bandwidth, and tunnel connectivity, and alert on tunnel drops so you hear about a problem before your users do. Watch for SKU-level throughput ceilings as traffic grows.
- **Plan non-overlapping address spaces.** On-premises, Azure VNet, and point-to-site client pools all need distinct, non-overlapping ranges or routing will break.

## When VPN Gateway Isn't the Right Tool

VPN Gateway is the right answer for encrypted hybrid connectivity over the internet at modest scale. It's not always the best fit:

- **For consistent high bandwidth and low latency**, use [ExpressRoute](/posts/2026-01-06-azure-expressroute/) for a private circuit, and keep a VPN as the encrypted failover path.
- **For many spoke VNets and branches at scale**, look at **Azure Virtual WAN**, which gives you a managed hub-and-spoke model with VPN, ExpressRoute, and point-to-site terminated in a Microsoft-managed hub.
- **For same-region VNet-to-VNet traffic** that doesn't need encryption in transit, **virtual network peering** is simpler and cheaper than a gateway.

## Conclusion

A VPN gateway isn't complicated to deploy, but the up-front choices, route-based, an AZ SKU, active-active, Standard zone-redundant public IPs, a roomy gateway subnet, are what determine whether it's a reliable production circuit or a source of recurring tickets. Make those choices deliberately, monitor the tunnel, and it'll quietly do its job.

For the full reference, start with [What is Azure VPN Gateway?](https://learn.microsoft.com/en-us/azure/vpn-gateway/vpn-gateway-about-vpngateways) and the [topology and design guide](https://learn.microsoft.com/en-us/azure/vpn-gateway/design).
