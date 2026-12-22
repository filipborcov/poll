// People in the poll. Shared by the page (window.POLL_ROSTER) and the server (require).
//
// ORDER MATTERS: ballots store a person's position in this list, not their name. Never reorder
// or delete entries, or old votes move to the wrong person. Someone who left gets "left: true":
// they are gone from the voting board and the results; their stored votes are kept but not shown.
//
// The list comes from the ClickUp workspace members (cu = ClickUp user id). This file is only the
// starting point: when CLICKUP_API_TOKEN is set in Vercel, api/people.js keeps the list in the
// database up to date and new people are added there, with their photos, after these entries.
// Adding someone here by hand: always copy their ClickUp photo too (profile_picture_url).
(function () {
  const PHOTOS = "https://attachments.clickup.com/profilePictures/";
  const PEOPLE = [
    { name: "Igor S.", cu: 88781568, photo: PHOTOS + "88781568_qnt.jpg" },
    { name: "Ilya S.", cu: 260521856, photo: PHOTOS + "260521856_vsb.jpg" },
    { name: "Inga L.", cu: 55472252, photo: PHOTOS + "55472252_twj.jpg" },
    { name: "Irma R.", cu: 100662569, photo: PHOTOS + "100662569_yoP.jpg" },
    { name: "Jurgita B.", cu: 762013, photo: PHOTOS + "762013_Agw.jpg" },
    { name: "Karolis G.", cu: 88709399, photo: PHOTOS + "88709399_suP.jpg" },
    { name: "Laura M.", cu: 36525948, photo: PHOTOS + "36525948_p39.jpg" },
    { name: "Marius T.", cu: 771854, photo: PHOTOS + "771854_RrB.jpeg" },
    { name: "Mike B.", cu: 8838087, photo: PHOTOS + "8838087_3ai.jpg" },
    { name: "Mikhail E.", cu: 42323723, photo: PHOTOS + "42323723_akG.jpg" },
    { name: "Nadil K.", cu: 18330400, photo: PHOTOS + "18330400_P1K.jpg" },
    { name: "Rajith K.", cu: 222041052, photo: PHOTOS + "222041052_uyt.jpg" },
    { name: "Roman M.", cu: 18347211, photo: PHOTOS + "18347211_KSb.jpg" },
    { name: "Sasha", cu: 446400003, photo: PHOTOS + "446400003_EKs.jpg" },
    { name: "Aistė B.", cu: 88763593, photo: PHOTOS + "88763593_qts.jpg" },
    { name: "Aleksandr S.", cu: 760994, photo: PHOTOS + "760994_PsZ.jpeg" },
    { name: "Anatoly N.", cu: 100611936, photo: PHOTOS + "100611936_GFx.jpg" },
    { name: "Anna E.", cu: 88767696, photo: PHOTOS + "88767696_1Wz.jpg" },
    { name: "Dmitry S.", cu: 302613976, photo: PHOTOS + "302613976_i54.jpg" },
    { name: "Filip B.", cu: 762563, photo: PHOTOS + "762563_wZB.jpg" },
    { name: "German N.", cu: 771855, photo: PHOTOS + "771855_hGy.jpeg" },
    { name: "Snezhana V.", cu: 94550396, photo: PHOTOS + "94550396_8AH.jpg", left: true },
    { name: "Viktorija Š.", cu: 768313, photo: PHOTOS + "768313_C3R.jpg" },
    { name: "Artem", cu: 112650887, photo: PHOTOS + "112650887_p0b.jpg" },
    { name: "Edita", cu: 112648659, photo: PHOTOS + "112648659_seg.jpg" },
    { name: "Shahzod", cu: 112648618, photo: PHOTOS + "112648618_Y6T.jpg" },
    { name: "Agnė", cu: 112645965, photo: PHOTOS + "112645965_uWj.jpg" },
    { name: "Ana", cu: 55428664, photo: PHOTOS + "55428664_4WM.jpg" },
    { name: "Valeriya S.", cu: 94562904, photo: PHOTOS + "94562904_2bU.jpg" },
  ];

  // ClickUp accounts that aren't people (service accounts). Everyone else in ClickUp is in the poll.
  const SKIP = [112660918];

  if (typeof module !== "undefined" && module.exports) module.exports = { PEOPLE, SKIP };
  else window.POLL_ROSTER = PEOPLE;
})();
