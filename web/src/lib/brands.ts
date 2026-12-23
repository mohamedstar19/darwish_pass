/**
 * Well-known companies, so entries can be grouped and recognized by icon.
 *
 * Everything here ships with the app. Icons are never fetched for an entry: whoever served them
 * would learn which sites a person has accounts on.
 */
export interface Brand {
  id: string;
  name: string;
  /** Arabic display name first, then other spellings people search for. */
  ar: string[];
  /** Hosts, matched with their subdomains. "google.*" also covers google.com.eg, google.fr… */
  hosts: string[];
  /** Android package prefixes. */
  apps: string[];
}

type Row = [id: string, name: string, ar: string, hosts: string, apps?: string];

/** The id is also the icon's key in brand-icons.ts (made by scripts/brand-icons.mjs). */
const ROWS: Row[] = [
  // Social and messaging
  ['facebook', 'Facebook', 'فيسبوك|فيس بوك|الفيس|فيس', 'facebook.com fb.com messenger.com m.me meta.com', 'com.facebook.'],
  ['instagram', 'Instagram', 'إنستجرام|انستغرام|انستقرام|انستا', 'instagram.com', 'com.instagram.'],
  ['threads', 'Threads', 'ثريدز', 'threads.net threads.com'],
  ['whatsapp', 'WhatsApp', 'واتساب|واتس اب|واتس', 'whatsapp.com wa.me', 'com.whatsapp'],
  ['x', 'X (Twitter)', 'إكس (تويتر)|تويتر|اكس', 'x.com twitter.com t.co', 'com.twitter.'],
  ['tiktok', 'TikTok', 'تيك توك|تيكتوك', 'tiktok.com', 'com.zhiliaoapp.musically com.ss.android.ugc.'],
  ['snapchat', 'Snapchat', 'سناب شات|سناب', 'snapchat.com', 'com.snapchat.'],
  ['linkedin', 'LinkedIn', 'لينكدإن|لينكد ان', 'linkedin.com', 'com.linkedin.'],
  ['pinterest', 'Pinterest', 'بنترست', 'pinterest.com pin.it', 'com.pinterest'],
  ['reddit', 'Reddit', 'ريديت', 'reddit.com', 'com.reddit.'],
  ['telegram', 'Telegram', 'تيليجرام|تلجرام|تليجرام', 'telegram.org telegram.me t.me', 'org.telegram.'],
  ['discord', 'Discord', 'ديسكورد', 'discord.com discordapp.com discord.gg', 'com.discord'],
  ['quora', 'Quora', 'كورا', 'quora.com', 'com.quora.'],
  ['tumblr', 'Tumblr', 'تمبلر', 'tumblr.com', 'com.tumblr'],
  ['vk', 'VK', 'في كي', 'vk.com', 'com.vkontakte.'],
  ['signal', 'Signal', 'سيجنال', 'signal.org', 'org.thoughtcrime.securesms'],
  ['viber', 'Viber', 'فايبر', 'viber.com', 'com.viber.'],
  ['line', 'LINE', 'لاين', 'line.me', 'jp.naver.line.'],
  ['wechat', 'WeChat', 'وي شات', 'wechat.com weixin.qq.com', 'com.tencent.mm'],
  ['bluesky', 'Bluesky', 'بلوسكاي', 'bsky.app bsky.social'],

  // Google, Microsoft, Apple and mail
  ['google', 'Google', 'جوجل|غوغل|قوقل|جيميل', 'google.* gmail.com googlemail.com googleapis.com firebase.com withgoogle.com', 'com.google.'],
  ['youtube', 'YouTube', 'يوتيوب', 'youtube.com youtu.be', 'com.google.android.youtube com.google.android.apps.youtube.'],
  ['microsoft', 'Microsoft', 'مايكروسوفت|هوتميل|اوتلوك', 'microsoft.com live.com outlook.com hotmail.com hotmail.co.uk msn.com office.com office365.com microsoftonline.com azure.com sharepoint.com onedrive.com skype.com windows.net bing.com', 'com.microsoft. com.skype.'],
  ['xbox', 'Xbox', 'إكس بوكس', 'xbox.com'],
  ['apple', 'Apple', 'أبل|ابل|ايكلاود', 'apple.com icloud.com me.com'],
  ['yahoo', 'Yahoo', 'ياهو', 'yahoo.* ymail.com', 'com.yahoo.'],
  ['proton', 'Proton', 'بروتون', 'proton.me protonmail.com protonvpn.com', 'ch.protonmail. ch.protonvpn.'],
  ['zoho', 'Zoho', 'زوهو', 'zoho.com zoho.eu zoho.sa', 'com.zoho.'],
  ['maildotru', 'Mail.ru', 'ميل رو', 'mail.ru', 'ru.mail.'],

  // Shopping
  ['amazon', 'Amazon', 'أمازون|سوق', 'amazon.* souq.com primevideo.com', 'com.amazon. in.amazon.'],
  ['aliexpress', 'AliExpress', 'علي إكسبريس|علي اكسبرس', 'aliexpress.com aliexpress.us', 'com.alibaba.aliexpresshd'],
  ['alibabadotcom', 'Alibaba', 'علي بابا', 'alibaba.com 1688.com', 'com.alibaba.intl.'],
  ['ebay', 'eBay', 'إيباي', 'ebay.*', 'com.ebay.'],
  ['etsy', 'Etsy', 'إتسي', 'etsy.com', 'com.etsy.'],
  ['shopify', 'Shopify', 'شوبيفاي', 'shopify.com myshopify.com', 'com.shopify.'],
  ['ikea', 'IKEA', 'إيكيا', 'ikea.com', 'com.ingka.ikea.'],
  ['nike', 'Nike', 'نايكي', 'nike.com', 'com.nike.'],
  ['adidas', 'adidas', 'أديداس', 'adidas.com adidas.com.eg', 'com.adidas.'],

  // Money
  ['paypal', 'PayPal', 'باي بال|بايبال', 'paypal.com paypal.me', 'com.paypal.'],
  ['payoneer', 'Payoneer', 'بايونير', 'payoneer.com', 'com.payoneer.'],
  ['wise', 'Wise', 'وايز', 'wise.com transferwise.com', 'com.transferwise.'],
  ['stripe', 'Stripe', 'سترايب', 'stripe.com', 'com.stripe.'],
  ['fawry', 'Fawry', 'فوري', 'fawry.com myfawry.com', 'com.fawry.'],
  ['visa', 'Visa', 'فيزا', 'visa.com'],
  ['mastercard', 'Mastercard', 'ماستركارد', 'mastercard.com'],
  ['binance', 'Binance', 'بينانس', 'binance.com', 'com.binance.'],
  ['coinbase', 'Coinbase', 'كوين بيس', 'coinbase.com', 'com.coinbase.'],
  ['okx', 'OKX', 'أوكي إكس', 'okx.com', 'com.okinc.okex.'],
  ['kucoin', 'KuCoin', 'كوكوين', 'kucoin.com', 'com.kubi.kucoin'],
  ['tradingview', 'TradingView', 'تريدنج فيو', 'tradingview.com', 'com.tradingview.'],

  // Phone and internet companies
  ['vodafone', 'Vodafone', 'فودافون', 'vodafone.com vodafone.com.eg', 'com.emeint.android.myservices com.vodafone.'],
  ['orange', 'Orange', 'أورنج', 'orange.com orange.eg orange.fr', 'com.orange.'],

  // Entertainment and games
  ['netflix', 'Netflix', 'نتفليكس|نتفلكس', 'netflix.com', 'com.netflix.'],
  ['spotify', 'Spotify', 'سبوتيفاي', 'spotify.com', 'com.spotify.'],
  ['soundcloud', 'SoundCloud', 'ساوند كلاود', 'soundcloud.com', 'com.soundcloud.'],
  ['deezer', 'Deezer', 'ديزر', 'deezer.com', 'deezer.android.'],
  ['twitch', 'Twitch', 'تويتش', 'twitch.tv', 'tv.twitch.'],
  ['kick', 'Kick', 'كيك', 'kick.com', 'com.kick.'],
  ['vimeo', 'Vimeo', 'فيميو', 'vimeo.com', 'com.vimeo.'],
  ['imdb', 'IMDb', 'آي إم دي بي', 'imdb.com', 'com.imdb.'],
  ['crunchyroll', 'Crunchyroll', 'كرانشي رول', 'crunchyroll.com', 'com.crunchyroll.'],
  ['steam', 'Steam', 'ستيم', 'steampowered.com steamcommunity.com', 'com.valvesoftware.'],
  ['epicgames', 'Epic Games', 'إيبك جيمز|فورتنايت', 'epicgames.com fortnite.com', 'com.epicgames.'],
  ['playstation', 'PlayStation', 'بلايستيشن|بلاي ستيشن', 'playstation.com sonyentertainmentnetwork.com', 'com.playstation. com.scee.'],
  ['nintendo', 'Nintendo', 'نينتندو', 'nintendo.com nintendo.net', 'com.nintendo.'],
  ['roblox', 'Roblox', 'روبلوكس', 'roblox.com', 'com.roblox.'],
  ['ea', 'EA', 'إي إيه', 'ea.com origin.com', 'com.ea.'],
  ['ubisoft', 'Ubisoft', 'يوبي سوفت', 'ubisoft.com ubi.com', 'com.ubisoft.'],
  ['riotgames', 'Riot Games', 'رايوت جيمز', 'riotgames.com leagueoflegends.com playvalorant.com', 'com.riotgames.'],
  ['patreon', 'Patreon', 'باتريون', 'patreon.com', 'com.patreon.'],

  // Travel and delivery
  ['uber', 'Uber', 'أوبر', 'uber.com ubereats.com', 'com.ubercab'],
  ['airbnb', 'Airbnb', 'إير بي إن بي', 'airbnb.com', 'com.airbnb.'],
  ['bookingdotcom', 'Booking.com', 'بوكينج', 'booking.com', 'com.booking'],
  ['tripadvisor', 'Tripadvisor', 'تريب أدفايزر', 'tripadvisor.com', 'com.tripadvisor.'],
  ['dhl', 'DHL', 'دي إتش إل', 'dhl.com'],
  ['fedex', 'FedEx', 'فيديكس', 'fedex.com', 'com.fedex.'],
  ['ups', 'UPS', 'يو بي إس', 'ups.com', 'com.ups.'],

  // Learning and jobs
  ['udemy', 'Udemy', 'يوديمي', 'udemy.com', 'com.udemy.'],
  ['coursera', 'Coursera', 'كورسيرا', 'coursera.org', 'org.coursera.'],
  ['duolingo', 'Duolingo', 'دولينجو', 'duolingo.com', 'com.duolingo'],
  ['khanacademy', 'Khan Academy', 'أكاديمية خان', 'khanacademy.org', 'org.khanacademy.'],
  ['indeed', 'Indeed', 'إنديد', 'indeed.com', 'com.indeed.'],
  ['upwork', 'Upwork', 'أب وورك', 'upwork.com', 'com.upwork.'],
  ['fiverr', 'Fiverr', 'فايفر', 'fiverr.com', 'com.fiverr.'],
  ['freelancer', 'Freelancer', 'فريلانسر', 'freelancer.com', 'com.freelancer.'],

  // Work tools and design
  ['zoom', 'Zoom', 'زووم|زوم', 'zoom.us zoom.com', 'us.zoom.'],
  ['slack', 'Slack', 'سلاك', 'slack.com', 'com.slack'],
  ['notion', 'Notion', 'نوشن', 'notion.so notion.com', 'notion.id'],
  ['trello', 'Trello', 'تريلو', 'trello.com', 'com.trello'],
  ['atlassian', 'Atlassian', 'أتلاسيان|جيرا', 'atlassian.com atlassian.net', 'com.atlassian.'],
  ['asana', 'Asana', 'أسانا', 'asana.com', 'com.asana.'],
  ['dropbox', 'Dropbox', 'دروب بوكس', 'dropbox.com', 'com.dropbox.'],
  ['mega', 'MEGA', 'ميجا', 'mega.nz mega.io', 'mega.privacy.'],
  ['evernote', 'Evernote', 'إيفرنوت', 'evernote.com', 'com.evernote'],
  ['adobe', 'Adobe', 'أدوبي', 'adobe.com', 'com.adobe.'],
  ['canva', 'Canva', 'كانفا', 'canva.com', 'com.canva.'],
  ['figma', 'Figma', 'فيجما', 'figma.com', 'com.figma.'],
  ['behance', 'Behance', 'بيهانس', 'behance.net', 'com.behance.'],
  ['dribbble', 'Dribbble', 'دريبل', 'dribbble.com'],
  ['envato', 'Envato', 'إنفاتو', 'envato.com themeforest.net codecanyon.net'],
  ['freepik', 'Freepik', 'فري بيك', 'freepik.com flaticon.com'],
  ['autodesk', 'Autodesk', 'أوتوديسك', 'autodesk.com', 'com.autodesk.'],
  ['grammarly', 'Grammarly', 'جرامرلي', 'grammarly.com', 'com.grammarly.'],
  ['medium', 'Medium', 'ميديم', 'medium.com', 'com.medium.'],
  ['mailchimp', 'Mailchimp', 'ميل تشيمب', 'mailchimp.com', 'com.mailchimp.'],
  ['hubspot', 'HubSpot', 'هاب سبوت', 'hubspot.com', 'com.hubspot.'],
  ['odoo', 'Odoo', 'أودو', 'odoo.com', 'com.odoo.'],
  ['sap', 'SAP', 'ساب', 'sap.com', 'com.sap.'],
  ['openai', 'OpenAI (ChatGPT)', 'شات جي بي تي|ChatGPT', 'openai.com chatgpt.com', 'com.openai.'],
  ['claude', 'Claude', 'كلود', 'claude.ai claude.com anthropic.com', 'com.anthropic.'],

  // Hosting and development
  ['github', 'GitHub', 'جيت هاب', 'github.com', 'com.github.'],
  ['gitlab', 'GitLab', 'جيت لاب', 'gitlab.com'],
  ['bitbucket', 'Bitbucket', 'بيت باكت', 'bitbucket.org'],
  ['stackoverflow', 'Stack Overflow', 'ستاك أوفرفلو', 'stackoverflow.com stackexchange.com'],
  ['npm', 'npm', 'إن بي إم', 'npmjs.com'],
  ['docker', 'Docker', 'دوكر', 'docker.com'],
  ['cloudflare', 'Cloudflare', 'كلاود فلير|كلاودفلير', 'cloudflare.com', 'com.cloudflare.'],
  ['amazonwebservices', 'AWS', 'أمازون ويب سيرفيسز', 'aws.amazon.com aws.com amazonaws.com', 'com.amazon.aws.'],
  ['digitalocean', 'DigitalOcean', 'ديجيتال أوشن', 'digitalocean.com'],
  ['oracle', 'Oracle', 'أوراكل', 'oracle.com oraclecloud.com', 'com.oracle.'],
  ['vercel', 'Vercel', 'فيرسيل', 'vercel.com'],
  ['netlify', 'Netlify', 'نتليفاي', 'netlify.com'],
  ['heroku', 'Heroku', 'هيروكو', 'heroku.com'],
  ['godaddy', 'GoDaddy', 'جودادي', 'godaddy.com', 'com.godaddy.'],
  ['namecheap', 'Namecheap', 'نيم شيب', 'namecheap.com', 'com.namecheap.'],
  ['hostinger', 'Hostinger', 'هوستنجر', 'hostinger.com', 'com.hostinger.'],
  ['hetzner', 'Hetzner', 'هيتزنر', 'hetzner.com hetzner.cloud'],
  ['ovh', 'OVHcloud', 'أو في إتش', 'ovh.com ovhcloud.com ovh.net'],
  ['contabo', 'Contabo', 'كونتابو', 'contabo.com'],
  ['cpanel', 'cPanel', 'سي بانل', 'cpanel.net'],
  ['wordpress', 'WordPress', 'ووردبريس|وورد بريس', 'wordpress.com wordpress.org', 'org.wordpress.'],
  ['wix', 'Wix', 'ويكس', 'wix.com', 'com.wix.'],
  ['webflow', 'Webflow', 'ويب فلو', 'webflow.com'],
  ['mongodb', 'MongoDB', 'مونجو دي بي', 'mongodb.com'],
  ['postman', 'Postman', 'بوستمان', 'postman.com getpostman.com'],
  ['jetbrains', 'JetBrains', 'جيت برينز', 'jetbrains.com'],
  ['n8n', 'n8n', 'إن إيت إن', 'n8n.io n8n.cloud'],
  ['huggingface', 'Hugging Face', 'هاجينج فيس', 'huggingface.co'],

  // Devices, networking and security
  ['samsung', 'Samsung', 'سامسونج', 'samsung.com smartthings.com', 'com.samsung. com.sec.'],
  ['huawei', 'Huawei', 'هواوي', 'huawei.com', 'com.huawei.'],
  ['xiaomi', 'Xiaomi', 'شاومي', 'xiaomi.com mi.com miui.com', 'com.xiaomi. com.mi.'],
  ['sony', 'Sony', 'سوني', 'sony.com', 'com.sony.'],
  ['lg', 'LG', 'إل جي', 'lg.com lge.com', 'com.lge.'],
  ['asus', 'ASUS', 'أسوس', 'asus.com', 'com.asus.'],
  ['dell', 'Dell', 'ديل', 'dell.com', 'com.dell.'],
  ['hp', 'HP', 'إتش بي', 'hp.com', 'com.hp.'],
  ['lenovo', 'Lenovo', 'لينوفو', 'lenovo.com', 'com.lenovo.'],
  ['nvidia', 'NVIDIA', 'إنفيديا', 'nvidia.com', 'com.nvidia.'],
  ['intel', 'Intel', 'إنتل', 'intel.com', 'com.intel.'],
  ['cisco', 'Cisco', 'سيسكو', 'cisco.com webex.com', 'com.cisco.'],
  ['mikrotik', 'MikroTik', 'ميكروتك', 'mikrotik.com', 'com.mikrotik.'],
  ['ubiquiti', 'Ubiquiti', 'يوبيكويتي', 'ui.com ubnt.com', 'com.ubnt.'],
  ['tplink', 'TP-Link', 'تي بي لينك', 'tp-link.com tplinkcloud.com', 'com.tplink.'],
  ['netgear', 'NETGEAR', 'نت جير', 'netgear.com', 'com.netgear.'],
  ['synology', 'Synology', 'سينولوجي', 'synology.com quickconnect.to', 'com.synology.'],
  ['qnap', 'QNAP', 'كيو ناب', 'qnap.com myqnapcloud.com', 'com.qnap.'],
  ['tailscale', 'Tailscale', 'تيل سكيل', 'tailscale.com', 'com.tailscale.'],
  ['teamviewer', 'TeamViewer', 'تيم فيور', 'teamviewer.com', 'com.teamviewer.'],
  ['anydesk', 'AnyDesk', 'أني ديسك', 'anydesk.com', 'com.anydesk.'],
  ['nordvpn', 'NordVPN', 'نورد في بي إن', 'nordvpn.com nordaccount.com', 'com.nordvpn.'],
  ['expressvpn', 'ExpressVPN', 'إكسبريس في بي إن', 'expressvpn.com', 'com.expressvpn.'],
  ['kaspersky', 'Kaspersky', 'كاسبرسكي', 'kaspersky.com', 'com.kaspersky. com.kms.'],
  ['bitdefender', 'Bitdefender', 'بيت ديفندر', 'bitdefender.com', 'com.bitdefender.'],
  ['mozilla', 'Mozilla', 'موزيلا|فايرفوكس', 'mozilla.org firefox.com', 'org.mozilla.'],
  ['opera', 'Opera', 'أوبرا', 'opera.com', 'com.opera.'],
];

export const BRANDS: Brand[] = ROWS.map(([id, name, ar, hosts, apps = '']) => ({
  id,
  name,
  ar: ar.split('|'),
  hosts: hosts.split(' '),
  apps: apps.split(' ').filter(Boolean),
}));
