import type {
  PackageFile,
  ProductPackageResponse,
  StoreRing,
  StoreSearchResult,
} from '../types/store';
import { normalizeSha256 } from './hash';
import {
  buildProxyDownloadUrl,
  formatBytes,
  sanitizeFileName,
  sanitizePackageUrl,
} from './urlSanitizer';

export interface SafeJsonResult<T> {
  isJson: boolean;
  data?: T;
  rawText: string;
}

/**
 * Safely reads a fetch Response as JSON without throwing a cryptic
 * `SyntaxError: Unexpected token 'T', "The page c"... is not valid JSON`
 * when a host returns plain text or HTML.
 */
export async function safeReadJson<T = unknown>(res: Response): Promise<SafeJsonResult<T>> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { isJson: false, rawText: '' };
  }
  try {
    const parsed = JSON.parse(trimmed) as T;
    return { isJson: true, data: parsed, rawText };
  } catch {
    return { isJson: false, rawText };
  }
}

export function formatApiFailureMessage(
  res: Response,
  rawText: string,
  fallbackMessage: string
): string {
  const snippet = rawText.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (
    res.status === 404 ||
    /page could not be found|cannot get \/api\//i.test(snippet) ||
    snippet.startsWith('<!DOCTYPE') ||
    snippet.startsWith('<html')
  ) {
    return 'Local FE3 companion server is not active on this host. Using direct browser Microsoft Store lookup instead.';
  }
  if (snippet.length > 0 && snippet.length <= 180) {
    return `${fallbackMessage} (HTTP ${res.status}: ${snippet})`;
  }
  return `${fallbackMessage} (HTTP ${res.status})`;
}

function normalizeImageUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('http://')) return trimmed.replace(/^http:\/\//i, 'https://');
  return trimmed;
}

function pickBestIcon(
  images?: Array<{ ImagePurpose?: string; Uri?: string; Url?: string; Width?: number }>
): string | null {
  if (!Array.isArray(images) || images.length === 0) return null;
  const preferredPurposes = ['Tile', 'Logo', 'Poster', 'BoxArt', 'SuperHeroArt'];
  for (const purpose of preferredPurposes) {
    const matches = images.filter(
      (img) =>
        img.ImagePurpose?.toLowerCase() === purpose.toLowerCase() && (img.Uri || img.Url)
    );
    if (matches.length > 0) {
      matches.sort((a, b) => (b.Width ?? 0) - (a.Width ?? 0));
      return normalizeImageUrl(matches[0].Uri ?? matches[0].Url);
    }
  }
  return normalizeImageUrl(images[0]?.Uri ?? images[0]?.Url);
}

/**
 * Search locally cached IndexedDB products completely offline.
 */
export function searchCachedCatalogOffline(
  query: string,
  cachedProducts: ProductPackageResponse[]
): StoreSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  return cachedProducts
    .filter(
      (p) =>
        p.title.toLowerCase().includes(needle) ||
        p.productId.toLowerCase().includes(needle) ||
        (p.publisher && p.publisher.toLowerCase().includes(needle)) ||
        (p.packageFamilyName && p.packageFamilyName.toLowerCase().includes(needle))
    )
    .map((p) => ({
      productId: p.productId,
      title: p.title,
      publisher: p.publisher ?? 'Cached Offline',
      iconUrl: p.iconUrl,
      rating: null,
      ratingsCount: null,
      price: 'Offline Cache',
      category: `${p.files.length} pkg${p.files.length === 1 ? '' : 's'}`,
    }));
}

/**
 * Direct browser Microsoft Store search using the CORS-enabled
 * DisplayCatalog Autosuggest endpoint (`displaycatalog.mp.microsoft.com`).
 * Requires ZERO Vercel / backend API calls.
 */
export async function searchMicrosoftStoreClientFallback(
  query: string,
  market = 'US'
): Promise<StoreSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const url = `https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=${encodeURIComponent(
    market
  )}&languages=en-US&productFamilyNames=apps,games&query=${encodeURIComponent(trimmed)}`;

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];

  const parsed = await safeReadJson<{
    Results?: Array<{
      ProductFamilyName?: string;
      Products?: Array<{
        ProductId?: string;
        Title?: string;
        Icon?: string;
        Type?: string;
        PublisherName?: string;
        AverageRating?: number;
        RatingCount?: number;
        DisplayPrice?: string;
        Images?: Array<{ ImagePurpose?: string; Uri?: string; Url?: string; Width?: number }>;
      }>;
    }>;
  }>(res);

  if (!parsed.isJson || !parsed.data) return [];

  const items: StoreSearchResult[] = [];
  for (const group of parsed.data.Results ?? []) {
    for (const p of group.Products ?? []) {
      const id = String(p.ProductId ?? '').trim().toUpperCase();
      if (!/^[0-9A-Z]{12,14}$/.test(id)) continue;
      if (items.some((existing) => existing.productId === id)) continue;

      const iconUrl = pickBestIcon(p.Images) ?? normalizeImageUrl(p.Icon);

      items.push({
        productId: id,
        title: String(p.Title ?? id),
        publisher: p.PublisherName ?? null,
        category: p.Type ?? group.ProductFamilyName ?? null,
        iconUrl,
        rating:
          typeof p.AverageRating === 'number' && p.AverageRating > 0
            ? Number(p.AverageRating.toFixed(1))
            : null,
        ratingsCount: typeof p.RatingCount === 'number' ? p.RatingCount : null,
        price: typeof p.DisplayPrice === 'string' ? p.DisplayPrice : null,
      });
    }
  }

  return items.slice(0, 18);
}

function normalizeArch(raw?: string | null): PackageFile['arch'] {
  const lower = (raw || '').toLowerCase();
  if (lower === 'x64' || lower === 'amd64') return 'x64';
  if (lower === 'arm64') return 'arm64';
  if (lower === 'x86') return 'x86';
  if (lower === 'arm') return 'arm';
  if (lower === 'neutral') return 'neutral';
  return 'any';
}

function detectInstallerFileType(
  url: string,
  installerType?: string
): PackageFile['type'] {
  const lower = url.toLowerCase().split('?')[0];
  if (lower.endsWith('.msixbundle')) return 'MSIX Bundle';
  if (lower.endsWith('.appxbundle')) return 'APPX Bundle';
  if (lower.endsWith('.msix')) return 'MSIX';
  if (lower.endsWith('.appx')) return 'APPX';
  if (installerType && /msix/i.test(installerType)) return 'MSIX';
  if (installerType && /appx/i.test(installerType)) return 'APPX';
  return 'Installer';
}

function extractFileNameFromUrl(
  urlStr: string,
  fallbackBase: string,
  arch: string,
  installerType?: string
): string {
  try {
    const parsed = new URL(urlStr);
    const seg = decodeURIComponent(parsed.pathname.split('/').pop() || '').trim();
    if (seg && /\.[a-z0-9]{2,12}$/i.test(seg)) {
      return sanitizeFileName(seg);
    }
  } catch {
    // fallback below
  }
  const ext =
    installerType && /^[a-z0-9]{2,10}$/i.test(installerType)
      ? installerType.toLowerCase()
      : 'exe';
  return sanitizeFileName(`${fallbackBase}_${arch}.${ext}`);
}

/**
 * Pure client-side Microsoft Store lookup using Microsoft's CORS-enabled
 * DisplayCatalog + StoreEdgeFD APIs. Makes ZERO Vercel or backend API calls.
 */
export async function fetchProductDirectFromBrowser(
  input: string,
  ring: StoreRing = 'Retail'
): Promise<ProductPackageResponse> {
  const trimmed = input.trim();
  let lookupId = trimmed;

  if (/marketplace\.microsoft\.com/i.test(trimmed)) {
    const slugMatch = trimmed.match(/\/saas\/([^/?#]+)/i);
    const idMatch = trimmed.match(/\b([0-9A-Z]{12,14})\b/i);
    if (idMatch) {
      lookupId = idMatch[1].toUpperCase();
    } else if (slugMatch) {
      const slugQuery = slugMatch[1].split('.').pop() || slugMatch[1];
      const results = await searchMicrosoftStoreClientFallback(
        slugQuery.replace(/[-_]+/g, ' ')
      );
      if (results.length > 0) {
        lookupId = results[0].productId;
      }
    }
  }

  const isPfn = /^[A-Za-z0-9.\-]+_[a-z0-9]{13}$/i.test(lookupId);
  const dcUrl = isPfn
    ? `https://displaycatalog.mp.microsoft.com/v7.0/products/lookup?alternateId=PackageFamilyName&Value=${encodeURIComponent(
        lookupId
      )}&market=US&languages=en-us&MS-CV=DGU1mcuYo0WMMp+F.1`
    : `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${encodeURIComponent(
        lookupId.toUpperCase()
      )}&market=US&languages=en-us&MS-CV=DGU1mcuYo0WMMp+F.1`;

  let productId = lookupId.toUpperCase();
  let title = lookupId;
  let publisher: string | null = null;
  let iconUrl: string | null = null;
  let description: string | null = null;
  let wuCategoryId: string | null = null;
  let packageFamilyName: string | null = isPfn ? lookupId : null;
  let foundInDisplayCatalog = false;

  try {
    const dcRes = await fetch(dcUrl, { headers: { Accept: 'application/json' } });
    if (dcRes.ok) {
      const parsedDc = await safeReadJson<{
        Products?: Array<{
          ProductId?: string;
          LocalizedProperties?: Array<{
            ProductTitle?: string;
            PublisherName?: string;
            ShortDescription?: string;
            ProductDescription?: string;
            Images?: Array<{ ImagePurpose?: string; Uri?: string; Width?: number }>;
          }>;
          DisplaySkuAvailabilities?: Array<{
            Sku?: {
              Properties?: {
                FulfillmentData?: {
                  WuCategoryId?: string;
                  PackageFamilyName?: string;
                };
              };
            };
          }>;
        }>;
      }>(dcRes);

      const prod = parsedDc.data?.Products?.[0];
      if (prod) {
        foundInDisplayCatalog = true;
        const loc = prod.LocalizedProperties?.[0];
        const skuProps = prod.DisplaySkuAvailabilities?.map(
          (a) => a.Sku?.Properties?.FulfillmentData
        ).find((fd) => fd?.WuCategoryId || fd?.PackageFamilyName);

        productId = (prod.ProductId || lookupId).toUpperCase();
        title = loc?.ProductTitle || productId;
        publisher = loc?.PublisherName || null;
        iconUrl = pickBestIcon(loc?.Images);
        description = loc?.ShortDescription || loc?.ProductDescription || null;
        wuCategoryId = skuProps?.WuCategoryId || null;
        packageFamilyName = skuProps?.PackageFamilyName || packageFamilyName;
      }
    }
  } catch {
    // Continue to StoreEdgeFD manifest lookup
  }

  // Query CORS-enabled StoreEdgeFD manifest for Spark/Win32 direct installers + supported architectures
  const files: PackageFile[] = [];
  const supportedArchSet = new Set<string>();
  let foundInStoreEdge = false;

  if (!isPfn || productId !== lookupId) {
    try {
      const edgeRes = await fetch(
        `https://storeedgefd.dsx.mp.microsoft.com/v9.0/packageManifests/${encodeURIComponent(
          productId
        )}`,
        { headers: { Accept: 'application/json' } }
      );
      if (edgeRes.ok) {
        const parsedEdge = await safeReadJson<{
          Data?: {
            PackageIdentifier?: string;
            Versions?: Array<{
              PackageVersion?: string;
              DefaultLocale?: {
                PackageName?: string;
                Publisher?: string;
                ShortDescription?: string;
                Description?: string;
              };
              Installers?: Array<{
                Architecture?: string;
                InstallerType?: string;
                InstallerUrl?: string;
                InstallerSha256?: string;
                PackageFamilyName?: string;
                AppsAndFeaturesEntries?: Array<{ DisplayVersion?: string }>;
              }>;
            }>;
          };
        }>(edgeRes);

        const data = parsedEdge.data?.Data;
        if (data) {
          foundInStoreEdge = true;
          const versionEntry = data.Versions?.[0];
          const locale = versionEntry?.DefaultLocale;
          if (!foundInDisplayCatalog && locale) {
            title = locale.PackageName || title;
            publisher = locale.Publisher || publisher;
            description = locale.ShortDescription || locale.Description || description;
          }

          const seenUrls = new Set<string>();
          for (const ver of data.Versions ?? []) {
            const verLabel =
              ver.PackageVersion && ver.PackageVersion !== 'Unknown'
                ? ver.PackageVersion
                : null;
            for (const inst of ver.Installers ?? []) {
              const arch = normalizeArch(inst.Architecture);
              if (arch !== 'any') supportedArchSet.add(arch);
              if (!packageFamilyName && inst.PackageFamilyName) {
                packageFamilyName = inst.PackageFamilyName;
              }
              if (!inst.InstallerUrl) continue;

              const sanitized = sanitizePackageUrl(inst.InstallerUrl, {
                allowOfficialInstallerHost: true,
              });
              if (!sanitized.ok || seenUrls.has(sanitized.url)) continue;
              seenUrls.add(sanitized.url);

              const fileName = extractFileNameFromUrl(
                sanitized.url,
                title.replace(/\s+/g, '_'),
                arch,
                inst.InstallerType
              );
              const resolvedVersion =
                verLabel || inst.AppsAndFeaturesEntries?.[0]?.DisplayVersion || null;

              files.push({
                id: `edge_${productId}_${arch}_${files.length}`,
                fileName,
                rawUrl: inst.InstallerUrl,
                url: sanitized.url,
                proxyUrl: buildProxyDownloadUrl(sanitized.url, fileName),
                type: detectInstallerFileType(sanitized.url, inst.InstallerType),
                arch,
                version: resolvedVersion,
                sizeBytes: 0,
                sizeLabel: null,
                digest: null,
                sha256: normalizeSha256(inst.InstallerSha256 ?? null),
                isFramework: false,
                isSigned: sanitized.isSigned,
                sanitizationNotes: sanitized.notes,
                modifiedAt: null,
              });
            }
          }
        }
      }
    } catch {
      // ignore StoreEdgeFD failure if DisplayCatalog succeeded
    }
  }

  if (!foundInDisplayCatalog && !foundInStoreEdge) {
    throw new Error(
      `Product "${input}" was not found in Microsoft DisplayCatalog or StoreEdgeFD.`
    );
  }

  return {
    productId,
    title,
    publisher,
    iconUrl,
    description,
    packageFamilyName,
    wuCategoryId,
    supportedArchitectures: Array.from(supportedArchSet),
    sourceMode: 'direct-browser',
    ring,
    fetchedAt: Date.now(),
    files,
    runtimes: [],
  };
}

/**
 * Generates a self-contained Windows PowerShell (.ps1) script that queries
 * Microsoft's FE3 Delivery SOAP endpoint directly from the user's PC
 * (ZERO Vercel/cloud API calls), downloads MSIX/APPX packages, and verifies SHA-256.
 */
export function buildPowerShellFe3Script(product: ProductPackageResponse): string {
  const safeTitle = (product.title || product.productId).replace(/[^A-Za-z0-9._ -]/g, '').trim();
  const folderName = sanitizeFileName(safeTitle || product.productId, product.productId).replace(
    /\s+/g,
    '_'
  );
  const wuCategoryId = product.wuCategoryId || '';
  const ring = product.ring || 'Retail';
  const branchReadiness = ring === 'Retail' ? 'CBB' : 'CB';

  return `# Sideload Zero-Server Local FE3 Downloader
# App: ${safeTitle} (${product.productId})
# Channel: ${ring} | WuCategoryId: ${wuCategoryId || 'Resolve via DisplayCatalog'}
# Runs 100% locally on your Windows PC — zero Vercel or third-party API calls!

$ErrorActionPreference = "Stop"
$ProductId = "${product.productId}"
$WuCategoryId = "${wuCategoryId}"
$FlightRing = "${ring}"
$BranchReadiness = "${branchReadiness}"
$OutDir = Join-Path (Get-Location) "${folderName}_Packages"

if (-not $WuCategoryId) {
  Write-Host "Resolving WuCategoryId directly from Microsoft DisplayCatalog..." -ForegroundColor Cyan
  $dc = Invoke-RestMethod -Uri "https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=$ProductId&market=US&languages=en-us&MS-CV=DGU1mcuYo0WMMp+F.1"
  $WuCategoryId = ($dc.Products[0].DisplaySkuAvailabilities | ForEach-Object { $_.Sku.Properties.FulfillmentData.WuCategoryId } | Where-Object { $_ } | Select-Object -First 1)
  if (-not $WuCategoryId) {
    throw "No WuCategoryId published for $ProductId. Try: winget download --id $ProductId --source msstore"
  }
}

$Fe3Url = "https://fe3cr.delivery.mp.microsoft.com/ClientWebService/client.asmx"
$Fe3SecUrl = "$Fe3Url/secured"
$Now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$Exp = (Get-Date).ToUniversalTime().AddMinutes(5).ToString("yyyy-MM-ddTHH:mm:ssZ")

function New-Fe3Header($Action, $To) {
  $MsgId = [guid]::NewGuid().ToString()
  return @"
  <s:Header>
    <a:Action s:mustUnderstand="1">http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService/$Action</a:Action>
    <a:MessageID>urn:uuid:$MsgId</a:MessageID>
    <a:To s:mustUnderstand="1">$To</a:To>
    <o:Security s:mustUnderstand="1" xmlns:o="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
      <u:Timestamp u:Id="_0"><u:Created>$Now</u:Created><u:Expires>$Exp</u:Expires></u:Timestamp>
      <wuws:WindowsUpdateTicketsToken wsu:id="ClientMSA" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd" xmlns:wuws="http://schemas.microsoft.com/msus/2014/10/WindowsUpdateAuthorization">
        <TicketType Name="MSA" Version="1.0" Policy="MBI_SSL"><user/></TicketType>
      </wuws:WindowsUpdateTicketsToken>
    </o:Security>
  </s:Header>
"@
}

Write-Host "1/3 Acquiring FE3 session cookie directly from Microsoft..." -ForegroundColor Cyan
$CookieBody = @"
<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:u="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
$(New-Fe3Header "GetCookie" $Fe3Url)
  <s:Body><GetCookie xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService"><oldCookie><Expiration>2019-01-01T00:00:00Z</Expiration></oldCookie><lastChange>2015-01-01T00:00:00Z</lastChange><currentTime>$Now</currentTime><protocolVersion>1.81</protocolVersion></GetCookie></s:Body>
</s:Envelope>
"@
$CookieResp = (Invoke-WebRequest -UseBasicParsing -Uri $Fe3Url -Method Post -ContentType "application/soap+xml; charset=utf-8" -Body $CookieBody).Content
$EncData = [regex]::Match($CookieResp, '<EncryptedData>(.*?)</EncryptedData>', 'Singleline').Groups[1].Value
$CookExp = [regex]::Match($CookieResp, '<Expiration>(.*?)</Expiration>', 'Singleline').Groups[1].Value

Write-Host "2/3 Querying available MSIX/APPX revisions for ${safeTitle}..." -ForegroundColor Cyan
$DeviceAttrs = "E:BranchReadinessLevel=$BranchReadiness&amp;FlightRing=$FlightRing&amp;InstallLanguage=en-US&amp;OSUpg=1&amp;InstallationType=Client&amp;OSSkuId=48&amp;App=WU&amp;AppVer=10.0.17134.471&amp;OSArchitecture=AMD64&amp;OSVersion=10.0.17134.471&amp;DeviceFamily=Windows.Desktop"
$SyncBody = @"
<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:u="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
$(New-Fe3Header "SyncUpdates" $Fe3Url)
  <s:Body>
    <SyncUpdates xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService">
      <cookie><Expiration>$CookExp</Expiration><EncryptedData>$EncData</EncryptedData></cookie>
      <parameters>
        <ExpressQuery>false</ExpressQuery>
        <InstalledNonLeafUpdateIDs><int>1</int><int>2</int><int>3</int><int>11</int><int>19</int></InstalledNonLeafUpdateIDs>
        <OtherCachedUpdateIDs/>
        <SkipSoftwareSync>false</SkipSoftwareSync>
        <NeedTwoGroupOutOfScopeUpdates>true</NeedTwoGroupOutOfScopeUpdates>
        <FilterAppCategoryIds><CategoryIdentifier><Id>$WuCategoryId</Id></CategoryIdentifier></FilterAppCategoryIds>
        <TreatAppCategoryIdsAsInstalled>true</TreatAppCategoryIdsAsInstalled>
        <AlsoPerformRegularSync>false</AlsoPerformRegularSync>
        <ComputerSpec/>
        <ExtendedUpdateInfoParameters><XmlUpdateFragmentTypes><XmlUpdateFragmentType>Extended</XmlUpdateFragmentType></XmlUpdateFragmentTypes><Locales><string>en-US</string></Locales></ExtendedUpdateInfoParameters>
        <ClientPreferredLanguages><string>en-US</string></ClientPreferredLanguages>
        <ProductsParameters><SyncCurrentVersionOnly>false</SyncCurrentVersionOnly><DeviceAttributes>$DeviceAttrs</DeviceAttributes><CallerAttributes>Interactive=1;IsSeeker=1;Acquisition=1;Id=Acquisition;</CallerAttributes><Products/></ProductsParameters>
      </parameters>
    </SyncUpdates>
  </s:Body>
</s:Envelope>
"@
$SyncResp = [System.Net.WebUtility]::HtmlDecode((Invoke-WebRequest -UseBasicParsing -Uri $Fe3Url -Method Post -ContentType "application/soap+xml; charset=utf-8" -Body $SyncBody).Content)

$Ids = @()
foreach ($m in [regex]::Matches($SyncResp, 'UpdateID="([^"]+)"\s+RevisionNumber="(\d+)"')) {
  $key = "$($m.Groups[1].Value):$($m.Groups[2].Value)"
  if ($Ids -notcontains $key) { $Ids += $key }
}

$FileMeta = @{}
foreach ($fm in [regex]::Matches($SyncResp, '<File\s+([^>]+?)(?:/>|>(.*?)</File>)', 'Singleline')) {
  $attrs = $fm.Groups[1].Value
  $name = [regex]::Match($attrs, 'InstallerSpecificIdentifier="([^"]+)"').Groups[1].Value
  $rawFn = [regex]::Match($attrs, 'FileName="([^"]+)"').Groups[1].Value
  $ext = [System.IO.Path]::GetExtension($rawFn)
  $fullName = if ($name -and $ext) { "$name$ext" } else { $rawFn }
  $digest = [regex]::Match($attrs, 'Digest="([^"]+)"').Groups[1].Value
  if ($fullName -match '\.(msixbundle|appxbundle|msix|appx)$' -and $digest) {
    $FileMeta[$digest] = $fullName
  }
}

Write-Host "3/3 Fetching sanitized CDN download links ($($Ids.Count) revisions)..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$RevXml = ($Ids | Select-Object -First 25 | ForEach-Object {
  $p = $_.Split(':')
  "<UpdateIdentity><UpdateID>$($p[0])</UpdateID><RevisionNumber>$($p[1])</RevisionNumber></UpdateIdentity>"
}) -join ""

$ExtBody = @"
<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:u="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
$(New-Fe3Header "GetExtendedUpdateInfo2" $Fe3SecUrl)
  <s:Body><GetExtendedUpdateInfo2 xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService"><updateIDs>$RevXml</updateIDs><infoTypes><XmlUpdateFragmentType>FileUrl</XmlUpdateFragmentType></infoTypes><deviceAttributes>$DeviceAttrs</deviceAttributes></GetExtendedUpdateInfo2></s:Body>
</s:Envelope>
"@
$ExtResp = [System.Net.WebUtility]::HtmlDecode((Invoke-WebRequest -UseBasicParsing -Uri $Fe3SecUrl -Method Post -ContentType "application/soap+xml; charset=utf-8" -Body $ExtBody).Content)

$Downloaded = 0
foreach ($loc in [regex]::Matches($ExtResp, '<FileLocation>.*?<FileDigest>([^<]+)</FileDigest>.*?<Url>([^<]+)</Url>.*?</FileLocation>', 'Singleline')) {
  $dig = $loc.Groups[1].Value.Trim()
  $url = $loc.Groups[2].Value.Trim()
  if ($FileMeta.ContainsKey($dig)) {
    $fn = $FileMeta[$dig]
    $dest = Join-Path $OutDir $fn
    Write-Host "Downloading $fn ..." -ForegroundColor Green
    Invoke-WebRequest -Uri $url -OutFile $dest
    $hash = (Get-FileHash -Path $dest -Algorithm SHA256).Hash.ToLower()
    Write-Host "  Saved: $dest" -ForegroundColor Gray
    Write-Host "  SHA-256: $hash" -ForegroundColor DarkGray
    $Downloaded++
  }
}

Write-Host ""
Write-Host "Done! Downloaded $Downloaded package(s) to $OutDir" -ForegroundColor Green
Write-Host "Install with: Add-AppxPackage -Path \`"$OutDir\\*.msixbundle\`"" -ForegroundColor Yellow
`;
}

export function formatBytesCompact(bytes: number): string {
  return formatBytes(bytes);
}
