import { steamIdPattern } from "./game-account-providers";
import { providerText } from "./integrations";

const endpoint = "https://steamcommunity.com/openid/login";
const namespace = "http://specs.openid.net/auth/2.0";
const identifier = `${namespace}/identifier_select`;
const identity = /^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
const required = [
  "op_endpoint",
  "identity",
  "claimed_id",
  "return_to",
  "response_nonce",
  "assoc_handle",
];

export function steamAuthorizationUrl(origin: string, callback: string) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({
    "openid.ns": namespace,
    "openid.mode": "checkid_setup",
    "openid.return_to": callback,
    "openid.realm": `${origin}/`,
    "openid.identity": identifier,
    "openid.claimed_id": identifier,
  }).toString();
  return url.href;
}

export async function confirmedSteamId(
  query: URLSearchParams,
  callback: string,
) {
  const fields = new URLSearchParams();
  for (const [key, value] of query) {
    if (key === "state") continue;
    if (
      !/^openid\.[a-z_]+$/.test(key) ||
      fields.has(key) ||
      /[\r\n\0]/.test(value)
    )
      return null;
    fields.set(key, value);
  }
  const read = (key: string) => fields.get(`openid.${key}`) ?? "";
  const claim = read("claimed_id");
  const steamId = identity.exec(claim)?.[1];
  const signed = read("signed").split(",");
  const nonce = read("response_nonce");
  const issued = Date.parse(nonce.slice(0, 20));
  if (
    read("ns") !== namespace ||
    read("mode") !== "id_res" ||
    read("op_endpoint") !== endpoint ||
    read("return_to") !== callback ||
    !steamId ||
    !steamIdPattern.test(steamId) ||
    read("identity") !== claim ||
    !read("sig") ||
    !required.every((key) => signed.includes(key) && read(key)) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ.+$/.test(nonce) ||
    !Number.isFinite(issued) ||
    issued < Date.now() - 600000 ||
    issued > Date.now() + 60000
  )
    return null;

  fields.set("openid.mode", "check_authentication");
  const verification = await providerText(endpoint, {
    method: "POST",
    body: fields,
  });
  const result = verification
    .split(/\r?\n/)
    .filter((line) => line.startsWith("is_valid:"));
  return result.length === 1 && result[0] === "is_valid:true" ? steamId : null;
}
