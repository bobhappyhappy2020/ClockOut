/*
 * Words a display name may not use. To change the rules, edit these lists.
 *
 * `anywhere`: refused even inside a longer name.
 * `word`: refused only as a word of its own, or as the whole name, because it is
 *   also part of ordinary names. "mod" is refused, "Modern Bob" is not.
 *
 * Capitals, spaces, - and _ do not matter, and neither do digits used as letters
 * ("4dm1n"), so write each word once, in small letters without spaces.
 */
export type WordList = { anywhere: string[]; word: string[] };

/** Names that sound like whoever runs the game. */
export const STAFF: WordList = {
  anywhere: [
    "administrator", "moderator", "gamemaster", "official", "customerservice", "clockout",
    "管理员", "管理員", "官方", "客服", "打卡下班",
  ],
  word: ["admin", "sysadmin", "mod", "gm", "staff", "support", "system", "developer", "系统", "系統", "版主"],
};

/** English, Malay and Chinese. */
export const OFFENSIVE: WordList = {
  anywhere: [
    "fuck", "shit", "cunt", "bitch", "whore", "nigger", "nigga", "faggot", "porn", "penis", "vagina", "hitler",
    "pukimak", "kimak", "cibai", "lancau", "lanjiao", "kontol", "pantat", "pundek",
    "傻逼", "傻屄", "煞笔", "操你", "肏", "草泥马", "他妈的", "你妈的", "干你娘", "幹你娘", "贱人", "賤人",
    "婊子", "鸡巴", "雞巴", "屌", "强奸", "強姦", "支那",
  ],
  word: [
    "fuk", "fck", "ass", "asshole", "arsehole", "dick", "cock", "pussy", "slut", "tit", "tits", "cum", "anal",
    "sex", "rape", "rapist", "nazi", "fag", "retard", "chink", "puki", "babi", "sial", "keling", "butoh",
  ],
};

/** Ordinary names that contain a word from `anywhere`, such as Yamashita. */
export const HARMLESS = ["shita", "scunthorpe"];
