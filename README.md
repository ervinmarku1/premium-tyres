# Premium Tyres Center — Inventar & Shitje

Program për gomisteri dhe servis makinash: inventar, arkë me barcode scanner, fatura, shitës
me role, lëvizje stoku dhe raporte. Punon pa internet; të dhënat ruhen në të
njëjtin kompjuter.

## Nisja

```bash
npm install
npm start          # hap programin (Electron)
npm test           # kontrollet automatike në Electron
npm run build:win  # instalues Windows në dist/
```

Mund të hapet edhe si faqe web (`index.html`), por vetëm përmes `https://` ose
`localhost` — jo `http://` në rrjet lokal, sepse shfletuesi bllokon funksionet
e sigurisë që programi përdor (`crypto`).

## Nisja e parë

Nuk ka fjalëkalim të paracaktuar. Në hapjen e parë programi kërkon të vendosësh
fjalëkalimin e administratorit (minimum 8 karaktere). **Ruhet i kriptuar dhe nuk
mund të rikuperohet** — mbaje mend.

Nëse programi është përdorur më parë, fjalëkalimi i vjetër vazhdon të punojë dhe
kalon vetë në formë të kriptuar në hyrjen e parë.

Llogaria `admin` shikon çdo panel. Shitësit shohin vetëm arkën dhe faturat e
tyre; anulimin e një fature duhet ta autorizojë administratori me fjalëkalim.

Kur dy punëtorë janë në një turn, te **Shitje e re** rreshti **Kush shet** tregon
emrat e shitësve aktivë: një klik e ndërron punëtorin pa fjalëkalim dhe pa e
humbur shportën. Shitja i shkon atij që është i zgjedhur kur
konfirmohet. Te *Administrator* kalohet vetëm me fjalëkalim.

## Kategoritë: faqja e parë

Administratori hyn te **Kategoritë**. Një klik hap produktet e asaj kategorie dhe
*Shto produkt* e ka kategorinë të zgjedhur. Fillimisht janë Goma, Vajra, Filtra,
Pjesë këmbimi, Gomisteri dhe Servis (dy të fundit pa stok).

Formulari ndryshon sipas kategorisë: goma ka përmasë, sezon, DOT dhe markë; vaji
viskozitet dhe litra; filtri llojin dhe makinat. Përmasa gjendet edhe si `2055516`.

## Klientët & Mjetet

Për çdo mjet ruhet targa, klienti, telefoni, modeli dhe shasia (opsionale). Kur te
arka shkruhet targa, shitja hyn vetë në historikun e mjetit; targa e re krijohet
bashkë me shitjen. *Shto punë me dorë* regjistron punë pa faturë dhe nuk prek
stokun. Fshirja është vetëm për administratorin. Targa del te fatura e programit,
por nuk i dërgohet pos.al. Gjithçka hyn në backup.

## Inventari dhe Produkte

**Inventari** është vetëm për shikim: gjendja, vlera, kërkimi, *Shit* dhe etiketa.
Shtimi, ndryshimi, stoku (±) dhe fshirja bëhen te **Produkte**, ku është edhe *Shto produkt*. Të dy panelet i
sheh vetëm administratori.

**Kategoritë** ka listën e plotë: *Shto kategori*, *Edito* dhe *Fshi*, edhe për ato
të programit. Ndryshimi i emrit kalon te produktet dhe ruan sjelljen (përmasa te
gomat, pa stok te servisi). Kur fshihet një kategori me produkte, programi
pyet ku të kalojnë.

**Raporte & Të dhëna** në menu mbledh Lëvizjet e stokut, Raportet, Historikun,
Importin dhe Eksportin. Punëtori sheh vetëm Historikun.

## Shënimet

**Shënimet** (vetëm administratori) mban detyrimet sipas klientit. *Shto klient*
e krijon një herë; brenda tij *＋ Shto detyrim* dhe *− Zbrit detyrim* shtojnë
rreshta në listën e tij, dhe programi nxjerr sa mbetet (Lek dhe Euro veç). Nuk
zbritet dot më shumë se detyrimi. Pagesat mbulojnë së pari detyrimin me datën më
të afërt. *Printo* te klienti nxjerr listën dhe
totalin e tij në printerin termik 80mm; *Printo listën* nxjerr të gjithë
klientët me detyrim. Numri i kuq në menu tregon klientët që duhet të paguajnë sot ose janë
vonuar. Shënimet para 2.7.0 grupohen vetë sipas emrit të klientit. Paneli hapet me një kod që vendoset herën e parë dhe kyçet
vetë kur del prej tij ose pas 5 minutash pa punë; kodi i harruar ndërrohet me
fjalëkalimin e administratorit. Kodi mbyll panelin, jo skedarin e backup-it, ku
shënimet lexohen. Shënimet nuk prekin stokun dhe shitjet, dhe hyjnë në backup.

## Njoftimet në Telegram

Te **Telegram** vendoset token-i i një boti (nga @BotFather) dhe biseda. Pas kësaj
çdo shitje dhe çdo anulim, i kujtdo punëtori, dërgon një mesazh me artikujt,
totalin dhe shitësin. Shitja nuk e pret internetin: pa lidhje mesazhi ruhet në
radhë dhe provohet çdo minutë.

## Fillimi nga e para

**Backup & Rikthim → Fshi të gjitha produktet…** merr backup, pyet dhe pastaj i
fshin. Me kutinë e shënuar fshihen edhe shitjet dhe lëvizjet, përveç faturave të
dërguara te pos.al. Seria KP nis nga 1, ndërsa FT vazhdon. Programi i ri nis bosh;
te .exe administratori pyetet një herë pas përditësimit në 2.0.0 nëse do t'i
fshijë provat.

## Fiskalizimi

Në arkë janë dy butona:

Dallohen vetëm nga ngjyra, pa tekst — arkëtari nuk ka çfarë të lexojë.
Llojin e thotë me fjalë dritarja e konfirmimit, para se të ndodhë gjësendi.

| Butoni | Ngjyra | Inventari | Fatura |
|---|---|---|---|
| ME fiskalizim | blu `#1557d6` | zbret | seria `FT-<vit>-00001`, dërgohet në programin e fiskalizimit |
| PA fiskalizim | jeshile e mbyllur `#0f5c3f` | zbret | seria `KP-<vit>-00001`, faturë jo-fiskale 80mm |

Inventari lëviz dhe shitja regjistrohet **në të dyja rastet**, përpara dhe
pavarësisht nga komunikimi me API-n: një program fiskal i rënë nuk bllokon
shitjen. Fatura që nuk fiskalizohet mbetet "në pritje" dhe dërgohet më vonë me
butonin **Fiskalizo** në Historik.

### Çfarë kthen programi fiskal

Dy raste, që të dyja të mbuluara:

1. **Kthen tekstin e gatshëm të faturës** → shtypet ashtu siç vjen, pa asnjë
   ndërhyrje (`#receipt-raw`).
2. **Kthen vetëm kodet** (NIVF, NSLF, linku i verifikimit) → fatura mban formën
   e këtij programi dhe kodet shtohen poshtë totalit (`#receipt-fiscal`).
   Kjo nuk është gabim: shumica e programeve të fiskalizimit punojnë kështu.

## Rrjedha e një shitjeje

Të dy butonat ndjekin të njëjtët katër hapa, të dukshëm në dritaren e konfirmimit:

1. **Konfirmim** — dritarja tregon artikujt, totalin, pagesën, kusurin, llojin
   e faturës dhe **mënyrën e pagesës** (*Me para në dorë* ose *Me kartë*).
   Derisa të shtypet *Konfirmo dhe printo*, asgjë nuk regjistrohet: as shitje,
   as lëvizje stoku, as thirrje te API-ja. *Anulo* ose `Esc` e lë shportën të
   paprekur.
2. **Shitja** regjistrohet dhe merr numrin e faturës.
3. **Stoku** zbritet dhe shënohet lëvizja.
4. **Formati i printimit** — vetëm për faturat fiskale kërkohet te programi i
   fiskalizimit.
5. **Fatura shfaqet në ekran**, e plotë, ashtu si do të dalë në letër. Butoni
   **Printo · 80mm** e çon te printeri termik; `×` e mbyll.

Hapat 2 dhe 3 ndodhin para hapit 4, prandaj një API e rënë nuk e humb shitjen.

Fatura **shfaqet gjithmonë** përpara se të shkojë te printeri. Printimi është një
buton larg, jo një dritare sistemi që hapet vetë: arkëtari e sheh atë që shiti
edhe kur printeri nuk përgjigjet, dhe mund ta rishtypë pa e rihapur shitjen.

Formati i faturës fiskale nuk ndërtohet nga ky program — vjen gati nga API-ja.
Lidhja bëhet nga vetë programi: **Fiskalizimi** në menunë anësore (vetëm
administratori). Aty vendosen adresa, token-i, njësia e biznesit, kodi i
operatorit, kodi i arkës (TCR) dhe afati i pritjes; butoni **Testo lidhjen** provon nëse programi
fiskal përgjigjet, pa lëshuar asnjë faturë. Konfigurimi ruhet në këtë
kompjuter dhe përfshihet në backup.

**Nuk kërkohet internet** mes këtij programi dhe programit fiskal: nëse ky i
fundit punon si `.exe` në të njëjtin kompjuter, thirrja shkon te
`127.0.0.1` dhe nuk del fare jashtë. A i lëshon ai faturat pa internet (pa
lidhje me tatimet) është çështje e atij programi — pyete shitësin e tij.

Po ashtu mund të konfigurohet nga konsola:

```js
Fiscal.setConfig({
  enabled: true,
  url: 'http://127.0.0.1:8080/api/invoice',
  token: '…',              // nëse kërkohet
  businessUnit: '…',       // kodi i vendit të ushtrimit të aktivitetit
  operatorCode: '…',       // kodi i operatorit
  tcr: '…'                 // kodi i arkës, shtypet në faturë
});
```

Kontrata e pritur dhe emrat alternativë të fushave janë dokumentuar në kreun e
[`fiscal.js`](fiscal.js). Teksti nën butonat tregon nëse programi fiskal është
i lidhur.

### pos.al — Integration API

Dokumentacioni zyrtar:
<https://documenter.getpostman.com/view/24433887/2sAXxWZ99H>. Programi e njeh
vetë pos.al-in nga adresa dhe dërgon faturën në formatin e tyre.

| Fusha te **Fiskalizimi** | Vlera |
|---|---|
| Adresa e API-së | `https://pos-al.ew.r.appspot.com/integrations/invoice` (plotësohet vetë kur është bosh ose kur aty është `https://pos.al…`) |
| Token / API key | çelësi që jep pos.al; dërgohet te `x-api-key`, me `x-auth-type: API_KEY` |
| ID e dyqanit | emri i dyqanit te pos.al (p.sh. `auto-servis`); dërgohet te `x-shop-id` dhe `shopId` |
| Njësia, operatori, TCR | s'nevojiten: vijnë nga pos.al me çdo faturë |

- **Testo lidhjen** lexon `GET /integrations/config/<dyqani>` dhe tregon
  kompaninë, NIPT-in, certifikatën (Test ose prodhim), skadencën dhe TVSH-në,
  pa lëshuar faturë. TVSH-ja ruhet dhe përdoret për artikujt. Nëse NIPT-i te
  pos.al ndryshon nga ai i faturës, del paralajmërim.
- **Fatura** shkon te `POST /integrations/invoice` si "Cash Invoice":
  - `orderId` është numri ynë (`FT-…`);
  - njësia është `XPP` (copë);
  - pa TVSH: `tax:false`, `taxRate:0`, `taxType:"TAX_FREE"`;
  - me TVSH: çmimi ndahet në pa TVSH + 20%;
  - paratë në dorë dërgohen si `CASH`/`BANKNOTE`, karta si `CASH`/`CARD`.
- **Përgjigjja `fisc`**:
  - `iic` del si NSLF, `fic` si NIVF dhe `url` si QR;
  - në faturë shtypen `invNum`, `tcrCode`, `operatorCode`, `businessUnitCode` dhe ora e lëshimit.
- **Offline** (`isOffline`, pa `fic`):
  - fatura shënohet **Offline — pret NIVF** dhe nuk ridërgohet, sepse pos.al e riprovon vetë çdo 30 minuta;
  - **Kontrollo** te Historiku pyet `GET /integrations/invoice/check/order/<dyqani>/<orderId>`.
- **Pa fatura të dyfishta.** Para se fatura të niset, shitja shënon `fiscalSentAt`. Çdo riprovim pyet më parë pos.al me `orderId` dhe ridërgon vetëm kur fatura s'është atje. Nëse pos.al s'përgjigjet ose ka faturë me të njëjtin numër por total tjetër, programi ndalon.
- **CORS** lejon `x-api-key`, `x-auth-type`, `x-shop-id` dhe `x-timeout` nga shfletuesi. Kjo u provua me 4 dhjetor 2026 me një kërkesë `OPTIONS` pa çelës.

**Adresa e API-së duhet të fillojë me `https://`.** Më 4 dhjetor, te kjo fushë u
shkrua `auto-servis`. Shfletuesi e lexoi si `http://127.0.0.1:8000/auto-servis`
dhe fatura FT-2026-00002 dështoi me `501` nga serveri lokal, pa arritur fare te
pos.al. Tani një vlerë e tillë nuk ruhet: dritarja e kalon te **ID e dyqanit**.

### Forma e faturës

Fatura ndjek dritaren e faturës së pos.al, hap pas hapi: koka jeshile **Sukses**,
germë pa serifa, emri i subjektit dhe NIPT-i majtas, adresa djathtas, titulli
**FATURË SHITJE**, **Nr.** `559/2026/<TCR>` dhe **Data** `dd-mm-vv oo:mm`, rreshti
**ALL** Kursi **1**, kolonat *Sasia · Çmimi · Vlera pa TVSH · TVSH · Totali*,
totali me monedhën, `Subjekt i TVSH-së`, NSLF/NIVF, pagesa në katër kolona
(*Fatura: · … · Pagesa: · …*), poshtë majtas TCR-ja, kodi i operatorit dhe njësia
e biznesit, djathtas kodi QR me *Detajet e faturës*. Butonat: mbyll, **Më shumë**
(Printo në A4, Verifiko në tatime) dhe **Printo | 80mm**.

**E njëjta formë me dhe pa fiskalizim.** NSLF, NIVF, TCR, kodi i operatorit dhe
njësia e biznesit dalin vetëm kur fatura është vërtet fiskalizuar. Pjesa tjetër
(koka, titulli, kolonat, totali, mënyra e pagesës) është fjalë për fjalë e njëjtë.

**QR edhe pa fiskalizim.** Fatura pa fiskalizim (`KP-…`) ka edhe ajo QR, që të
dalë e plotë. QR-ja mban tekst të thjeshtë, jo linkun e tatimeve: dyqanin, NIPT-in,
"Fature pa fiskalizim KP-…", datën dhe totalin. Nën të nuk shkruhet asgjë, por
kush e skanon lexon që fatura nuk është fiskalizuar. Butoni "Verifiko në tatime" nuk del për këto fatura. Fatura fiskale që ende pret
fiskalizimin (`FT-…`) mbetet pa QR, deri sa të vijnë kodet.

Të dhënat e kokës dhe regjimi i TVSH-së qëndrojnë në një vend të vetëm, te
`BUSINESS` në [`app.js`](app.js):

```js
const BUSINESS = {
  name: 'Premium Tyres Center',
  nipt: '',
  address: '',
  currency: 'ALL',
  vatSubject: false,   // true → TVSH-ja llogaritet me vatRate
  vatRate: 0.2
};
```

Kur `vatSubject` është `false`, TVSH-ja shtypet 0 dhe vlera pa TVSH barazohet me
totalin — pikërisht si te fatura e programit fiskal për një subjekt jo-TVSH.

Kodi QR vizatohet nga linku i verifikimit që kthen programi fiskal, me
[`qrcode.js`](qrcode.js) (Kazuhiko Arase, MIT); nëse programi e kthen si figurë
(`data:image…`), shtypet ashtu siç vjen.

Nëse API-ja kthen faturën e gatshme si tekst, ajo shtypet e paprekur
(`#receipt-raw`) dhe forma e mësipërme nuk përdoret fare.

### Mënyra e pagesës

Zgjidhet në dritaren e konfirmimit dhe ruhet te shitja si `paymentMethod`:

| Zgjedhja | Fatura | Pagesa | Dërgohet si |
| --- | --- | --- | --- |
| Me para në dorë | Me para në dorë | Kartëmonedha dhe monedha | `CASH` |
| Me kartë | Jo me para në dorë | Kartë bankare | `NONCASH` |

### Mbetet për t'u bërë

- **Data** dërgohet te API-ja si ISO/UTC; nëse programi fiskal pret orën vendore
  me zhvendosje, ndryshimi bëhet te `buildPayload()`.

## Importi i produkteve

Menuja **Importo produkte** (vetëm administratori) merr listën e produkteve
nga një program tjetër — pos.al ose çdo tjetër — dhe e hedh në inventar.

- Formatet: **CSV, TSV, JSON**. Ndarësi (`;` `,` tab `|`) gjendet vetë.
- Nëse programi tjetër nuk ka as eksport as API: në shfletues zgjidh tabelën e
  produkteve, `Ctrl+C`, dhe ngjite te kutia **… ose ngjit nga pos.al**. Mund të
  bëhet faqe pas faqeje — rihedhja përditëson, nuk dyfishon.
- Nëse lista e kopjuar nuk ka rresht koke, hiq shenjën te **Rreshti i parë mban
  emrat e kolonave** dhe lidhi kolonat vetë.
- Numrat lexohen në të gjitha trajtat: `1.250,00`, `1,250.00`, `3.500`, `1 500 Lek`.
  Një ndarës i vetëm me tre shifra pas tij merret si mijëshe (`3.500` = 3500),
  sepse çmimet në Lek nuk kanë presje dhjetore.
- Kolonat lidhen vetë sipas emrave shqip ose anglisht; hapi 2 i lë
  administratorit fjalën e fundit, dhe hapi 3 tregon tre rreshtat e parë
  ashtu si do të hyjnë.
- **Emri** dhe **barcode-i** janë të detyrueshëm; rreshtat pa to anashkalohen
  dhe numërohen në raport.
- Produktet me barcode që ekziston përditësohen (ose lihen të paprekura, sipas
  zgjedhjes), kështu që i njëjti skedar mund të rihidhet pa krijuar dublikata.
- Te produktet ekzistuese ndryshohen vetëm fushat që skedari i ka: një kolonë që
  mungon ose një qelizë bosh e lë vlerën e vjetër. Një `0` i shkruar e zeron.
- Çdo ndryshim stoku shënohet në Lëvizjet e stokut (Hyrje ose Dalje) me
  referencën `Import`.

Merr një backup përpara importit të parë.

## Barcode i gjeneruar dhe etiketa

Artikujt që vijnë pa barcode (kabllo, këllëfë, shërbime) marrin një kod nga
vetë programi: te **Produkt i ri**, butoni **Gjenero** pranë fushës
*Barcode / SKU*.

- Kodi është **EAN-13** dhe fillon me `200` (p.sh. `2000000000015`). Kjo është
  zona që GS1 ua lë dyqaneve për përdorim të brendshëm: nuk përkon kurrë me
  barcode-in e një prodhuesi, dhe scanner-i USB e lexon si çdo barcode tjetër.
- Numri rendor ruhet te numëratorët (`counters`, çelësi `EAN-200`), bashkë me
  ata të faturave, prandaj hyn edhe në backup. Programi kalon mbi çdo kod të
  zënë (nga produktet, faturat e vjetra ose lëvizjet e stokut), edhe pas një
  importi ose rikthimi backup-i.
- **Gjenero** mbush vetëm fushën bosh. Kur aty ka një kod, nuk e prek: fshije
  vetë nëse do një të ri.

**Vetëm barcode, jo QR.** Kur lexuesi kap QR-në e kutisë (një link), programi e
pastron fushën dhe kërkon barcode-in me vija. Vetë lexuesi mund të ndalohet nga
manuali i tij ("Disable QR Code"). Skanimi njihet vetëm te fushat e barcode-it: te
çmimi, sasia, emri dhe komenti kodi hiqet dhe mbetet ajo që ishte.

**Etiketa.** Te Inventari ose Produkte, butoni `▥` në rreshtin e produktit hap etiketën:
emri dhe barcode-i me shifrat poshtë shiritave, pa çmim.
**Printo etiketën** e çon te printeri i etiketave, në letër **40 × 30 mm**;
fatura mbetet te printeri termik 80mm. Printeri zgjidhet te dritarja e printimit. Barcode-i vizatohet nga vetë programi
(SVG), pa bibliotekë dhe pa internet. Moduli është 0,25 mm (2 pika në
203dpi; barcode-i 28,25 mm i gjerë), që shiritat të dalin të barabartë.

Etiketa del për çdo kod: EAN-13 vizatohet si EAN-13, të tjerët (UPC me 12 shifra,
kode si `GLASS-001`) si **Code 128**. Kodet me shkronja mbi rreth 15 shenja ose me
`ë`/`ç` nuk nxënë në 40 mm: hap **Redakto**, fshi kodin dhe shtyp **Gjenero**.

Etiketa u provua me printim në PDF dhe duke e rilexuar barcode-in nga piksela
e faqes. Me printerin dhe scanner-in e dyqanit provoje një herë, para se të
printosh shumë etiketa.

## Servisi dhe shërbimet

Produktet me kategori **Servis** ose **Shërbim** nuk kanë stok: shiten gjithmonë,
nuk kërkojnë sasi dhe nuk dalin te stoku i ulët.

## Anulimi i një fature fiskale

Anulimi bëhet vetëm në këtë program; pos.al nuk njoftohet. Dialogu e paralajmëron
arkëtarin që fatura të anulohet edhe atje.

## Barcode dhe etiketa

Te produkti skano kodin ose shtyp **Gjenero**. Për çdo kod del
fotoja e barcode-it; **Ruaj dhe printo etiketën** e ruan produktin dhe hap
printimin 40×30 mm. Rishtypja bëhet me butonin ▥ te rreshti i produktit.

## Backup

Të dhënat ruhen **vetëm në këtë kompjuter**. Paneli **Backup & Rikthim** (vetëm
admin) shkarkon një backup të plotë JSON — produkte, shitës, fatura, lëvizje,
numëratorët e faturave, fjalëkalimet e kriptuara dhe konfigurimin fiskal — dhe
e rikthen nga skedar. Programi kujton vetë kur backup-i i kalon 7 ditë.

Eksporte të veçanta CSV: inventari, shitjet (me statusin fiskal), lëvizjet e
stokut.

> Skedari i backup-it përmban të dhëna të ndjeshme. Mos e ndaj me të tretë.

**Kalimi nga shfletuesi te programi i instaluar.** Programi `.exe` ka memorien
e vet: të dhënat e Edge-it nuk kalojnë vetë. Merr backup në Edge dhe rikthe atë
në program. Pas kësaj puno vetëm me njërin, që numrat e faturave të mos
përsëriten.

**Pa dritare native `confirm()` / `alert()`.** Në `.exe` (Electron në Windows),
pas një dritareje të tillë fushat nuk pranojnë më shkrim, edhe kur klikon mbi
to, derisa të kalosh te një program tjetër e të kthehesh (gabimi i Electron-it
[#41602](https://github.com/electron/electron/issues/41602) /
[#41603](https://github.com/electron/electron/issues/41603)). Kjo ndodhte pas
pyetjes "Të vazhdohet?" te rikthimi i backup-it. Tani çdo pyetje bëhet me
dialogun e programit, `ask()` te `app.js`. Butoni i paracaktuar aty është "Jo",
që Enter-i i lexuesit të barkodit të mos konfirmojë gabimisht. Dritaret e
printimit dhe të zgjedhjes së skedarit nuk e shkaktojnë problemin: u provua me
tastierë të vërtetë në `.exe`. Testet kontrollojnë që asnjë `confirm()` /
`alert()` të mos thirret.

## Përditësimet automatike

Programi i instaluar kontrollon depon `ervinmarku1/premium-tyres`
pas nisjes, çdo 2 orë dhe me butonin *Kontrollo për përditësim*. Depoja duhet të
jetë publike dhe mban vetëm instaluesit, jo kodin. Me `npm start` butoni duket,
por përditësimet nuk punojnë. Mos përdor kurrë depon e një programi tjetër.

Version i ri: rrit `version` te `package.json`, `npm test`, `npm run build:win`,
pastaj ngarko te një release `vX.Y.Z` tre skedarët nga `dist/`: instaluesin
`.exe`, `.exe.blockmap` dhe `latest.yml`.

## Skedarët

| Skedari | Përmbajtja |
|---|---|
| [`index.html`](index.html) | struktura e ndërfaqes |
| [`app.js`](app.js) | e gjithë logjika: inventar, arkë, role, raporte, backup |
| [`fiscal.js`](fiscal.js) | lidhja me programin e fiskalizimit |
| [`qrcode.js`](qrcode.js) | gjeneruesi i kodit QR (qrcode-generator 2.0.4, MIT) |
| [`style.css`](style.css), [`pos.css`](pos.css) | stilet; `pos.css` ngarkohet i dyti dhe mbivendos |
| [`electron-main.js`](electron-main.js) | dritarja e programit në Windows dhe përditësimet automatike |
| [`preload.js`](preload.js) | ura e vetme faqe ↔ Electron, vetëm për përditësimin |
| [`sw.js`](sw.js) | puna offline në shfletues |
| [`test/e2e.js`](test/e2e.js), [`test/produktet.js`](test/produktet.js), [`test/shenime.js`](test/shenime.js) | testet; [`test/run.js`](test/run.js) i nis njëkohësisht |

## Kufizime të njohura

- Autentifikimi është vetëm në anën e klientit. Kushdo me akses fizik në
  kompjuter dhe njohuri bazë mund të ndryshojë të dhënat nga mjetet e
  shfletuesit. Për kontroll të vërtetë duhet një server.
- Nuk ka sinkronizim mes pajisjeve: çdo kompjuter ka të dhënat e veta.
- Fatura jo-fiskale nuk është dokument tatimor. Fiskalizimin verifikoje me
  kontabilistin.
