(function () {
  // UI languages. English is the default; the choice is kept in localStorage.
  const LANG_KEY = "team-rank-poll-lang";
  const LANGS = [
    ["en", "EN", "English"],
    ["lt", "LT", "Lietuvių"],
    ["ru", "RU", "Русский"],
    ["kk", "KZ", "Қазақша"],
  ];

  // Plural word for a vote count, per language.
  const VOTES = {
    en: (n) => (n === 1 ? "vote" : "votes"),
    lt: (n) => (n % 10 === 1 && n % 100 !== 11 ? "balsas" : n % 10 >= 2 && n % 10 <= 9 && (n % 100 < 10 || n % 100 >= 20) ? "balsai" : "balsų"),
    ru: (n) => (n % 10 === 1 && n % 100 !== 11 ? "голос" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "голоса" : "голосов"),
    kk: () => "дауыс",
  };

  const S = {
    en: {
      enterRoom: "Enter the waiting room", nickLabel: "Nickname",
      agreeHtml: "I agree to the <a href=\"#\" data-rules>privacy policy</a>",
      rulesTitle: "Privacy policy", close: "Close",
      rulesHtml: "<ol><li><strong>Voting is anonymous.</strong> Nobody sees who voted how: ballots are stored separately from nicknames and are not linked to you.</li><li><strong>Results will be published</strong> in the company's general chat, for internal company use only.</li><li><strong>Your nickname is visible</strong> to everyone in the waiting room, together with how many people have voted (but not for whom).</li><li><strong>Storage.</strong> We keep only your nickname and the anonymous ballots, for this internal vote only, and share them with no one outside the company. Data is kept for no longer than six months, then deleted. Nicknames are deleted earlier, when a new round starts; you can also ask the admin to remove yours.</li></ol>",
      errNick: "Enter a nickname (up to 32 characters).", errAgree: "Tick “I agree to the privacy policy” first.", errTaken: "This nickname is taken, pick another one.",
      roomTitle: "Waiting room", roomWait: "Waiting for the admin to start the vote…", roomCount: "In the room: {n}", roomEmpty: "Nobody here yet",
      you: "you", leave: "Leave the room", startBtn: "Start the vote", stopBtn: "Back to the waiting room",
      stopConfirm: "Close voting and send everyone back to the waiting room? Votes already cast are kept.",
      kick: "Remove", kickConfirm: "Remove “{nick}” from the room?", adminNote: "You are the admin. To vote yourself, enter a nickname and join the room.",
      votedOf: "Voted: {a} of {b}", doneAll: "Finished all polls: {a} of {b}", votingOpen: "The vote has started!",
      toRoom: "Waiting room →", toResults: "Results →",
      errNotJoined: "Join the waiting room first.", errNotStarted: "Voting hasn't started yet.",
      title: "Choose the BEST",
      loading: "Loading…", loadingResults: "Loading results…", error: "Error", home: "← Home", back: "← Back",
      dbOnline: "☁ Database online, votes: {n}", dbDown: "⚠ Database unavailable, votes may not sync",
      people: "{n} people", voted: "✓ Voted", letsVote: "Let’s vote →", yourVotes: "Your votes: {a} of {b}",
      alreadyVoted: "You have already voted in this poll.",
      boardHint: "Drag people from the left onto the scale: <strong>the higher, the better</strong>, anywhere from 0 to 100. Leave anyone you don't know on the left.",
      noIdea: "No idea / don't work with them", dragHere: "Drag here", rated: "Rated: {a} of {b}", submit: "Submit", saving: "Saving…",
      needOne: "Place at least one person on the scale.",
      thanks: "Thanks! Your vote for “{name}” is saved.", saveFailed: "Could not save",
      noVotes: "no votes", accessDenied: "Access denied.", resultsTitle: "Results", results: "📊 Results", noVotesYet: "No votes yet",
      overall: "🏆 Overall ranking", scale: "0–100: top of board = 100, bottom = 0",
      person: "Person", total: "Total", average: "average", votesCol: "Votes", ratedBy: "rated by",
      ballotsLine: "Ballots: <strong>{n}</strong> · score = height on the board: top = 100, bottom = 0 (older list ballots: 1st place = 100, last = 0); “No idea” is not counted",
      dbOnlineBallots: "☁ Database online, ballots: {n}", dbDownErr: "⚠ Database unavailable: {e}",
      resetTitle: "Reset the poll", resetDesc: "Deletes ALL votes from the shared database. This cannot be undone.",
      resetBtn: "Reset the poll", resetConfirm: "DELETE ALL VOTES from the shared database? This cannot be undone.",
      resetDone: "Poll reset. All votes deleted.", resetFailed: "Reset failed",
      errAlreadyDevice: "You have already voted in this poll from this device",
      errEmpty: "Empty ballot: place at least one person on the board", errSave: "Could not save ({s})",
      depTitle: "Departments from Teamsite Pro",
      depNever: "Not loaded yet.",
      depInfo: "Shown: {a} of {b} · updated {at}",
      depBtn: "Load departments",
      depLoading: "Loading…",
      depDone: "Departments loaded: {n}.",
      depWorkload: "Workload",
      depAll: "All",
      depFrom: "from {n} h",
      depHours: "{n} h",
      depNobody: "Nobody in this department",
      depNoneLeft: "No department has that many hours.",
      depErr_not_configured: "Teamsite Pro is not connected yet: its MCP token is not set in Vercel.",
      depNoHours: "Teamsite Pro does not send hours yet, so the slider is off.",
      depPending: "Press “Load departments” to apply.",
      depErr_unauthorized: "Teamsite Pro refused access: check the MCP token in Vercel.",
      depErr_unreachable: "Teamsite Pro did not answer. Try again a bit later.",
      depErr_bad_answer: "Teamsite Pro sent an answer without departments. The saved departments are unchanged.",
      depErr: "Could not load departments: {e}",
      polls: {
        speed: ["Speed at work", "Periodic updates, reaction to posts, fast answers to your questions, etc."],
        comm: ["Communication", "Nice, friendly, help as much as you ask, always ready for help."],
        nobug: ["No-bug guarantee", "Closing tasks and mostly none of them have obvious bugs."],
        amount: ["Amount of work", "Person produces a huge amount of work (huge big tasks, or a lot of small tasks)."],
        punct: ["Punctuality", "Person is always online during working hours and helps later on rare urgent requests."],
        ai: ["AI skills", "Person uses AI and agents in daily work."],
      },
    },
    lt: {
      enterRoom: "Įeiti į laukimo kambarį", nickLabel: "Slapyvardis",
      agreeHtml: "Sutinku su <a href=\"#\" data-rules>privatumo politika</a>",
      rulesTitle: "Privatumo politika", close: "Uždaryti",
      rulesHtml: "<ol><li><strong>Balsavimas anoniminis.</strong> Niekas nemato, kas kaip balsavo: biuleteniai saugomi atskirai nuo slapyvardžių ir nesiejami su jumis.</li><li><strong>Rezultatai bus paskelbti</strong> bendrame įmonės pokalbyje, tik vidiniam įmonės naudojimui.</li><li><strong>Jūsų slapyvardį mato</strong> visi laukimo kambaryje, taip pat kiek žmonių jau balsavo (bet ne už ką).</li><li><strong>Saugojimas.</strong> Saugome tik jūsų slapyvardį ir anoniminius biuletenius, tik šiam vidiniam balsavimui, ir neperduodame jų niekam už įmonės ribų. Duomenys saugomi ne ilgiau kaip šešis mėnesius, tada ištrinami. Slapyvardžiai ištrinami anksčiau, prasidėjus naujam turui; taip pat galite paprašyti administratoriaus ištrinti jūsų slapyvardį.</li></ol>",
      errNick: "Įveskite slapyvardį (iki 32 simbolių).", errAgree: "Pirmiausia pažymėkite „Sutinku su privatumo politika“.", errTaken: "Šis slapyvardis užimtas, pasirinkite kitą.",
      roomTitle: "Laukimo kambarys", roomWait: "Laukiame, kol administratorius pradės balsavimą…", roomCount: "Kambaryje: {n}", roomEmpty: "Kol kas nieko nėra",
      you: "jūs", leave: "Išeiti iš kambario", startBtn: "Pradėti balsavimą", stopBtn: "Grąžinti į laukimo kambarį",
      stopConfirm: "Uždaryti balsavimą ir grąžinti visus į laukimo kambarį? Jau atiduoti balsai išliks.",
      kick: "Pašalinti", kickConfirm: "Pašalinti „{nick}“ iš kambario?", adminNote: "Jūs esate administratorius. Norėdami balsuoti patys, įveskite slapyvardį ir įeikite į kambarį.",
      votedOf: "Balsavo: {a} iš {b}", doneAll: "Atliko visas apklausas: {a} iš {b}", votingOpen: "Balsavimas prasidėjo!",
      toRoom: "Laukimo kambarys →", toResults: "Rezultatai →",
      errNotJoined: "Pirmiausia įeikite į laukimo kambarį.", errNotStarted: "Balsavimas dar neprasidėjo.",
      title: "Išrink GERIAUSIUS",
      loading: "Kraunama…", loadingResults: "Kraunami rezultatai…", error: "Klaida", home: "← Pradžia", back: "← Atgal",
      dbOnline: "☁ Duomenų bazė veikia, balsų: {n}", dbDown: "⚠ Duomenų bazė nepasiekiama, balsai gali nesisinchronizuoti",
      people: "{n} žmonės", voted: "✓ Balsuota", letsVote: "Balsuoti →", yourVotes: "Jūsų balsai: {a} iš {b}",
      alreadyVoted: "Jūs jau balsavote šioje apklausoje.",
      boardHint: "Tempkite žmones iš kairės į skalę: <strong>kuo aukščiau, tuo geriau</strong>, bet kur nuo 0 iki 100. Tuos, kurių nepažįstate, palikite kairėje.",
      noIdea: "Nežinau / nedirbu su jais", dragHere: "Tempkite čia", rated: "Įvertinta: {a} iš {b}", submit: "Pateikti", saving: "Išsaugoma…",
      needOne: "Padėkite į skalę bent vieną žmogų.",
      thanks: "Ačiū! Jūsų balsas už „{name}“ išsaugotas.", saveFailed: "Nepavyko išsaugoti",
      noVotes: "nėra balsų", accessDenied: "Prieiga uždrausta.", resultsTitle: "Rezultatai", results: "📊 Rezultatai", noVotesYet: "Balsų dar nėra",
      overall: "🏆 Bendras reitingas", scale: "0–100: lauko viršus = 100, apačia = 0",
      person: "Žmogus", total: "Iš viso", average: "vidurkis", votesCol: "Balsai", ratedBy: "įvertino",
      ballotsLine: "Biuletenių: <strong>{n}</strong> · balas = aukštis lauke: viršus = 100, apačia = 0 (senesni sąrašo biuleteniai: 1 vieta = 100, paskutinė = 0); „Nežinau“ neskaičiuojama",
      dbOnlineBallots: "☁ Duomenų bazė veikia, biuletenių: {n}", dbDownErr: "⚠ Duomenų bazė nepasiekiama: {e}",
      resetTitle: "Atstatyti apklausą", resetDesc: "Ištrins VISUS balsus iš bendros duomenų bazės. To atšaukti negalima.",
      resetBtn: "Atstatyti apklausą", resetConfirm: "IŠTRINTI VISUS BALSUS iš bendros duomenų bazės? To atšaukti negalima.",
      resetDone: "Apklausa atstatyta. Visi balsai ištrinti.", resetFailed: "Atstatyti nepavyko",
      errAlreadyDevice: "Jūs jau balsavote šioje apklausoje iš šio įrenginio",
      errEmpty: "Tuščias biuletenis: padėkite į lauką bent vieną žmogų", errSave: "Nepavyko išsaugoti ({s})",
      depTitle: "Skyriai iš Teamsite Pro",
      depNever: "Dar neįkelta.",
      depInfo: "Rodoma: {a} iš {b} · atnaujinta {at}",
      depBtn: "Įkelti skyrius",
      depLoading: "Kraunama…",
      depDone: "Įkelta skyrių: {n}.",
      depWorkload: "Krūvis",
      depAll: "Visi",
      depFrom: "nuo {n} val.",
      depHours: "{n} val.",
      depNobody: "Šiame skyriuje nieko nėra",
      depNoneLeft: "Tiek valandų neturi nė vienas skyrius.",
      depErr_not_configured: "Teamsite Pro dar neprijungtas: Vercel nenurodytas jo MCP raktas.",
      depNoHours: "Teamsite Pro dar nesiunčia valandų, todėl slankiklis išjungtas.",
      depPending: "Paspauskite „Įkelti skyrius“, kad pritaikytumėte.",
      depErr_unauthorized: "Teamsite Pro nesuteikė prieigos: patikrinkite MCP raktą Vercel.",
      depErr_unreachable: "Teamsite Pro neatsakė. Pabandykite kiek vėliau.",
      depErr_bad_answer: "Teamsite Pro atsakyme nėra skyrių. Išsaugoti skyriai nepakeisti.",
      depErr: "Nepavyko įkelti skyrių: {e}",
      polls: {
        speed: ["Darbo greitis", "Reguliarūs atnaujinimai, reakcija į įrašus, greiti atsakymai į jūsų klausimus ir pan."],
        comm: ["Bendravimas", "Malonus, draugiškas, padeda tiek, kiek paprašai, visada pasiruošęs padėti."],
        nobug: ["Darbas be klaidų", "Užbaigia užduotis, ir daugumoje jų nėra akivaizdžių klaidų."],
        amount: ["Darbo kiekis", "Atlieka labai daug darbo (didelės užduotys arba daug mažų užduočių)."],
        punct: ["Punktualumas", "Darbo valandomis visada prisijungęs ir retais skubiais atvejais padeda ir vėliau."],
        ai: ["DI įgūdžiai", "Kasdieniame darbe naudoja dirbtinį intelektą ir agentus."],
      },
    },
    ru: {
      enterRoom: "Зайти в комнату ожидания", nickLabel: "Никнейм",
      agreeHtml: "Я согласен с <a href=\"#\" data-rules>политикой конфиденциальности</a>",
      rulesTitle: "Политика конфиденциальности", close: "Закрыть",
      rulesHtml: "<ol><li><strong>Голосование анонимное.</strong> Никто не видит, кто как проголосовал: бюллетени хранятся отдельно от ников и не связаны с вами.</li><li><strong>Результаты голосования будут опубликованы</strong> в общем чате компании, только для внутреннего использования компании.</li><li><strong>Ваш ник видят все</strong> в комнате ожидания, а также сколько человек уже проголосовало (но не за кого).</li><li><strong>Хранение.</strong> Мы храним только ваш ник и анонимные бюллетени, только для этого внутреннего голосования, и никому вне компании их не передаём. Данные хранятся не дольше полугода, потом удаляются. Ники удаляются раньше, когда начинается новый раунд; также можно попросить администратора удалить ваш ник.</li></ol>",
      errNick: "Впишите никнейм (до 32 символов).", errAgree: "Сначала поставьте галочку «Я согласен с политикой конфиденциальности».", errTaken: "Этот никнейм уже занят, выберите другой.",
      roomTitle: "Комната ожидания", roomWait: "Ждём, когда администратор начнёт голосование…", roomCount: "В комнате: {n}", roomEmpty: "Пока никого нет",
      you: "вы", leave: "Выйти из комнаты", startBtn: "Начать голосование", stopBtn: "Вернуть в комнату ожидания",
      stopConfirm: "Закрыть голосование и вернуть всех в комнату ожидания? Уже отданные голоса сохранятся.",
      kick: "Убрать", kickConfirm: "Убрать «{nick}» из комнаты?", adminNote: "Вы администратор. Чтобы проголосовать самому, впишите ник и зайдите в комнату.",
      votedOf: "Проголосовали: {a} из {b}", doneAll: "Прошли все опросы: {a} из {b}", votingOpen: "Голосование началось!",
      toRoom: "Комната ожидания →", toResults: "Результаты →",
      errNotJoined: "Сначала зайдите в комнату ожидания.", errNotStarted: "Голосование ещё не началось.",
      title: "Выбери ЛУЧШИХ",
      loading: "Загрузка…", loadingResults: "Загрузка результатов…", error: "Ошибка", home: "← На главную", back: "← Назад",
      dbOnline: "☁ База онлайн, голосов: {n}", dbDown: "⚠ База недоступна, голоса могут не синхронизироваться",
      people: "{n} человек", voted: "✓ Голос учтён", letsVote: "Голосовать →", yourVotes: "Ваши голоса: {a} из {b}",
      alreadyVoted: "Вы уже проголосовали в этом опросе.",
      boardHint: "Перетащите людей слева на шкалу: <strong>чем выше, тем лучше</strong>, в любое место от 0 до 100. Кого не знаете, оставьте слева.",
      noIdea: "Не знаю / не работаю с ними", dragHere: "Тяните сюда", rated: "Оценено: {a} из {b}", submit: "Отправить", saving: "Сохраняем…",
      needOne: "Поставьте на шкалу хотя бы одного человека.",
      thanks: "Спасибо! Голос за «{name}» сохранён.", saveFailed: "Не удалось сохранить",
      noVotes: "нет голосов", accessDenied: "Нет доступа.", resultsTitle: "Результаты", results: "📊 Результаты", noVotesYet: "Пока нет голосов",
      overall: "🏆 Общий рейтинг", scale: "0–100: верх поля = 100, низ = 0",
      person: "Человек", total: "Итого", average: "среднее", votesCol: "Голосов", ratedBy: "оценили",
      ballotsLine: "Бюллетеней: <strong>{n}</strong> · балл = высота на поле: верх = 100, низ = 0 (старые бюллетени-списки: 1-е место = 100, последнее = 0); «Не знаю» не учитывается",
      dbOnlineBallots: "☁ База онлайн, бюллетеней: {n}", dbDownErr: "⚠ База недоступна: {e}",
      resetTitle: "Сбросить голосование", resetDesc: "Удалит ВСЕ голоса из общей базы. Действие необратимо.",
      resetBtn: "Сбросить голосование", resetConfirm: "УДАЛИТЬ ВСЕ ГОЛОСА из общей базы? Это нельзя отменить.",
      resetDone: "Голосование сброшено. Все голоса удалены.", resetFailed: "Сброс не удался",
      errAlreadyDevice: "Вы уже голосовали в этом опросе с этого устройства",
      errEmpty: "Пустой бюллетень: поставьте на поле хотя бы одного человека", errSave: "Не удалось сохранить ({s})",
      depTitle: "Отделы из Teamsite Pro",
      depNever: "Ещё не загружены.",
      depInfo: "Показано: {a} из {b} · обновлено {at}",
      depBtn: "Подгрузить отделы",
      depLoading: "Загрузка…",
      depDone: "Отделы загружены: {n}.",
      depWorkload: "Нагрузка",
      depAll: "Все",
      depFrom: "от {n} ч",
      depHours: "{n} ч",
      depNobody: "В отделе никого нет",
      depNoneLeft: "Отделов с такой нагрузкой нет.",
      depErr_not_configured: "Teamsite Pro ещё не подключён: в Vercel не задан токен его MCP.",
      depNoHours: "Teamsite Pro пока не отдаёт часы, поэтому ползунок выключен.",
      depPending: "Нажмите «Подгрузить отделы», чтобы применить.",
      depErr_unauthorized: "Teamsite Pro не пустил: проверьте токен MCP в Vercel.",
      depErr_unreachable: "Teamsite Pro не ответил. Попробуйте чуть позже.",
      depErr_bad_answer: "В ответе Teamsite Pro нет отделов. Сохранённые отделы не изменились.",
      depErr: "Не удалось загрузить отделы: {e}",
      polls: {
        speed: ["Скорость в работе", "Регулярные апдейты, реакция на сообщения, быстрые ответы на ваши вопросы и т.д."],
        comm: ["Коммуникация", "Приятный, дружелюбный, помогает столько, сколько попросишь, всегда готов помочь."],
        nobug: ["Гарантия без багов", "Закрывает задачи, и в большинстве из них нет очевидных багов."],
        amount: ["Объём работы", "Делает огромный объём работы (большие задачи или много мелких)."],
        punct: ["Пунктуальность", "Всегда онлайн в рабочее время и помогает позже при редких срочных запросах."],
        ai: ["Навыки ИИ", "Использует ИИ и агентов в ежедневной работе."],
      },
    },
    kk: {
      enterRoom: "Күту бөлмесіне кіру", nickLabel: "Лақап ат",
      agreeHtml: "<a href=\"#\" data-rules>Құпиялылық саясатымен</a> келісемін",
      rulesTitle: "Құпиялылық саясаты", close: "Жабу",
      rulesHtml: "<ol><li><strong>Дауыс беру анонимді.</strong> Кім қалай дауыс бергенін ешкім көрмейді: бюллетеньдер лақап аттардан бөлек сақталады және сізбен байланыстырылмайды.</li><li><strong>Нәтижелер</strong> компанияның ортақ чатында, тек компания ішінде пайдалану үшін жарияланады.</li><li><strong>Лақап атыңызды</strong> күту бөлмесіндегі барлығы көреді, сондай-ақ қанша адам дауыс бергенін (бірақ кімге екенін емес).</li><li><strong>Сақтау.</strong> Біз тек лақап атыңызды және анонимді бюллетеньдерді, тек осы ішкі дауыс беру үшін сақтаймыз және компаниядан тыс ешкімге бермейміз. Деректер алты айдан аспайтын мерзімге сақталады, содан кейін өшіріледі. Лақап аттар ертерек, жаңа раунд басталғанда өшіріледі; әкімшіден лақап атыңызды өшіруді де сұрай аласыз.</li></ol>",
      errNick: "Лақап атты енгізіңіз (32 таңбаға дейін).", errAgree: "Алдымен «Құпиялылық саясатымен келісемін» белгісін қойыңыз.", errTaken: "Бұл лақап ат бос емес, басқасын таңдаңыз.",
      roomTitle: "Күту бөлмесі", roomWait: "Әкімші дауыс беруді бастағанын күтеміз…", roomCount: "Бөлмеде: {n}", roomEmpty: "Әзірге ешкім жоқ",
      you: "сіз", leave: "Бөлмеден шығу", startBtn: "Дауыс беруді бастау", stopBtn: "Күту бөлмесіне қайтару",
      stopConfirm: "Дауыс беруді жауып, барлығын күту бөлмесіне қайтару керек пе? Берілген дауыстар сақталады.",
      kick: "Шығару", kickConfirm: "«{nick}» бөлмеден шығарылсын ба?", adminNote: "Сіз әкімшісіз. Өзіңіз дауыс беру үшін лақап атты енгізіп, бөлмеге кіріңіз.",
      votedOf: "Дауыс бергендер: {b} ішінен {a}", doneAll: "Барлық сауалнаманы өткендер: {b} ішінен {a}", votingOpen: "Дауыс беру басталды!",
      toRoom: "Күту бөлмесі →", toResults: "Нәтижелер →",
      errNotJoined: "Алдымен күту бөлмесіне кіріңіз.", errNotStarted: "Дауыс беру әлі басталған жоқ.",
      title: "ЕҢ ҮЗДІКТЕРДІ таңда",
      loading: "Жүктелуде…", loadingResults: "Нәтижелер жүктелуде…", error: "Қате", home: "← Басты бет", back: "← Артқа",
      dbOnline: "☁ Дерекқор қосулы, дауыстар: {n}", dbDown: "⚠ Дерекқор қолжетімсіз, дауыстар синхрондалмауы мүмкін",
      people: "{n} адам", voted: "✓ Дауыс берілді", letsVote: "Дауыс беру →", yourVotes: "Сіздің дауыстарыңыз: {b} ішінен {a}",
      alreadyVoted: "Сіз бұл сауалнамада дауыс бердіңіз.",
      boardHint: "Адамдарды сол жақтан шкалаға сүйреңіз: <strong>неғұрлым жоғары болса, соғұрлым жақсы</strong>, 0-ден 100-ге дейін кез келген жерге. Танымайтын адамдарды сол жақта қалдырыңыз.",
      noIdea: "Білмеймін / бірге жұмыс істемеймін", dragHere: "Осында сүйреңіз", rated: "Бағаланды: {b} ішінен {a}", submit: "Жіберу", saving: "Сақталуда…",
      needOne: "Шкалаға кемінде бір адамды қойыңыз.",
      thanks: "Рақмет! «{name}» бойынша дауысыңыз сақталды.", saveFailed: "Сақтау мүмкін болмады",
      noVotes: "дауыс жоқ", accessDenied: "Қол жеткізу жоқ.", resultsTitle: "Нәтижелер", results: "📊 Нәтижелер", noVotesYet: "Әзірге дауыс жоқ",
      overall: "🏆 Жалпы рейтинг", scale: "0–100: алаңның жоғарғы жағы = 100, төменгі жағы = 0",
      person: "Адам", total: "Барлығы", average: "орташа", votesCol: "Дауыстар", ratedBy: "бағалағандар",
      ballotsLine: "Бюллетеньдер: <strong>{n}</strong> · балл = алаңдағы биіктік: жоғары = 100, төмен = 0 (ескі тізім-бюллетеньдер: 1-орын = 100, соңғы = 0); «Білмеймін» есептелмейді",
      dbOnlineBallots: "☁ Дерекқор қосулы, бюллетеньдер: {n}", dbDownErr: "⚠ Дерекқор қолжетімсіз: {e}",
      resetTitle: "Дауыс беруді тазалау", resetDesc: "Ортақ дерекқордағы БАРЛЫҚ дауыстарды өшіреді. Бұл әрекетті қайтару мүмкін емес.",
      resetBtn: "Дауыс беруді тазалау", resetConfirm: "Ортақ дерекқордағы БАРЛЫҚ ДАУЫСТАРДЫ өшіру керек пе? Мұны қайтару мүмкін емес.",
      resetDone: "Дауыс беру тазаланды. Барлық дауыстар өшірілді.", resetFailed: "Тазалау сәтсіз аяқталды",
      errAlreadyDevice: "Сіз бұл сауалнамада осы құрылғыдан дауыс бердіңіз",
      errEmpty: "Бос бюллетень: алаңға кемінде бір адамды қойыңыз", errSave: "Сақтау мүмкін болмады ({s})",
      depTitle: "Teamsite Pro бөлімдері",
      depNever: "Әлі жүктелмеген.",
      depInfo: "Көрсетілген: {b} ішінен {a} · жаңартылды {at}",
      depBtn: "Бөлімдерді жүктеу",
      depLoading: "Жүктелуде…",
      depDone: "Жүктелген бөлімдер: {n}.",
      depWorkload: "Жүктеме",
      depAll: "Барлығы",
      depFrom: "{n} сағ бастап",
      depHours: "{n} сағ",
      depNobody: "Бұл бөлімде ешкім жоқ",
      depNoneLeft: "Мұндай жүктемесі бар бөлім жоқ.",
      depErr_not_configured: "Teamsite Pro әлі қосылмаған: Vercel-де оның MCP токені көрсетілмеген.",
      depNoHours: "Teamsite Pro әзірге сағаттарды жібермейді, сондықтан жүгірткі өшірулі.",
      depPending: "Қолдану үшін «Бөлімдерді жүктеу» түймесін басыңыз.",
      depErr_unauthorized: "Teamsite Pro рұқсат бермеді: Vercel-дегі MCP токенін тексеріңіз.",
      depErr_unreachable: "Teamsite Pro жауап бермеді. Сәл кейінірек қайталап көріңіз.",
      depErr_bad_answer: "Teamsite Pro жауабында бөлімдер жоқ. Сақталған бөлімдер өзгерген жоқ.",
      depErr: "Бөлімдерді жүктеу мүмкін болмады: {e}",
      polls: {
        speed: ["Жұмыс жылдамдығы", "Тұрақты жаңартулар, хабарламаларға жауап беру, сұрақтарыңызға жылдам жауаптар және т.б."],
        comm: ["Қарым-қатынас", "Сыпайы, мейірімді, сұрағаныңызша көмектеседі, әрқашан көмектесуге дайын."],
        nobug: ["Қатесіз жұмыс кепілдігі", "Тапсырмаларды аяқтайды, олардың көбінде айқын қателер болмайды."],
        amount: ["Жұмыс көлемі", "Өте көп жұмыс атқарады (үлкен тапсырмалар немесе көптеген ұсақ тапсырмалар)."],
        punct: ["Уақытқа ұқыптылық", "Жұмыс уақытында әрқашан онлайн және сирек шұғыл өтініштерде кейінірек те көмектеседі."],
        ai: ["ЖИ дағдылары", "Күнделікті жұмыста жасанды интеллект пен агенттерді қолданады."],
      },
    },
  };

  function readLang() {
    try {
      const v = localStorage.getItem(LANG_KEY);
      if (v && S[v]) return v;
    } catch (_) {}
    return "en";
  }
  let lang = readLang();

  function t(key, vars) {
    let s = (S[lang] && S[lang][key]) || S.en[key] || key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return s;
  }

  function votes(n) {
    if (n === 0) return t("noVotes");
    return n + " " + (VOTES[lang] || VOTES.en)(n);
  }

  // Put this language's title and poll names/descriptions into the shared config.
  function applyToConfig() {
    const cfg = window.POLL_CONFIG;
    if (!cfg) return;
    cfg.TITLE = t("title");
    const polls = (S[lang] && S[lang].polls) || S.en.polls;
    for (const id in cfg.TEAMS) {
      const p = polls[id] || S.en.polls[id];
      if (!p) continue;
      cfg.TEAMS[id].name = cfg.TEAMS[id].short = p[0];
      cfg.TEAMS[id].desc = p[1];
    }
    document.documentElement.lang = lang === "kk" ? "kk" : lang;
  }

  function setLang(next) {
    if (!S[next] || next === lang) return false;
    lang = next;
    try { localStorage.setItem(LANG_KEY, next); } catch (_) {}
    applyToConfig();
    return true;
  }

  applyToConfig();
  window.I18N = { t, votes, setLang, getLang: () => lang, LANGS };
})();
