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
      agreeHtml: "I agree to the <a href=\"#\" data-rules>rules</a>",
      rulesTitle: "Rules", close: "Close",
      rulesHtml: "<ol><li><strong>Voting is anonymous.</strong> Nobody sees who voted how: ballots are stored separately from nicknames and are not linked to you.</li><li><strong>Results are shown to everyone.</strong> The final scores and ranking of each person will be announced to the whole team.</li><li><strong>Your nickname is visible</strong> to everyone in the waiting room, together with how many people have voted (but not for whom).</li><li><strong>Your data.</strong> We keep only your nickname and the anonymous ballots, only for this internal company vote, and share them with no one. Nicknames are deleted when a new round starts; you can ask the admin to remove yours earlier.</li></ol>",
      errNick: "Enter a nickname (up to 32 characters).", errAgree: "Tick “I agree to the rules” first.", errTaken: "This nickname is taken, pick another one.",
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
      boardHint: "Drag people onto the board: <strong>the higher, the better</strong>. Leave anyone you don't know in the middle, in “No idea”. Horizontal position doesn't matter.",
      noIdea: "No idea / don't work with them", rated: "Rated: {a} of {b}", submit: "Submit", saving: "Saving…",
      needOne: "Place at least one person on the board (above or below “No idea”).",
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
      agreeHtml: "Sutinku su <a href=\"#\" data-rules>taisyklėmis</a>",
      rulesTitle: "Taisyklės", close: "Uždaryti",
      rulesHtml: "<ol><li><strong>Balsavimas anoniminis.</strong> Niekas nemato, kas kaip balsavo: biuleteniai saugomi atskirai nuo slapyvardžių ir nesiejami su jumis.</li><li><strong>Rezultatai bus parodyti visiems.</strong> Galutiniai kiekvieno žmogaus balai ir reitingas bus paskelbti visai komandai.</li><li><strong>Jūsų slapyvardį mato</strong> visi laukimo kambaryje, taip pat kiek žmonių jau balsavo (bet ne už ką).</li><li><strong>Jūsų duomenys.</strong> Saugome tik jūsų slapyvardį ir anoniminius biuletenius, tik šiam vidiniam įmonės balsavimui, ir niekam jų neperduodame. Slapyvardžiai ištrinami prasidėjus naujam turui; galite paprašyti administratoriaus ištrinti jūsų slapyvardį anksčiau.</li></ol>",
      errNick: "Įveskite slapyvardį (iki 32 simbolių).", errAgree: "Pirmiausia pažymėkite „Sutinku su taisyklėmis“.", errTaken: "Šis slapyvardis užimtas, pasirinkite kitą.",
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
      boardHint: "Tempkite žmones į lauką: <strong>kuo aukščiau, tuo geriau</strong>. Tuos, kurių nepažįstate, palikite viduryje, skiltyje „Nežinau“. Padėtis horizontaliai neturi reikšmės.",
      noIdea: "Nežinau / nedirbu su jais", rated: "Įvertinta: {a} iš {b}", submit: "Pateikti", saving: "Išsaugoma…",
      needOne: "Padėkite į lauką bent vieną žmogų (virš arba po „Nežinau“).",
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
      agreeHtml: "Соглашаюсь с <a href=\"#\" data-rules>правилами</a>",
      rulesTitle: "Правила", close: "Закрыть",
      rulesHtml: "<ol><li><strong>Голосование анонимное.</strong> Никто не видит, кто как проголосовал: бюллетени хранятся отдельно от ников и не связаны с вами.</li><li><strong>Результаты будут показаны всем.</strong> Итоговые баллы и рейтинг каждого человека будут оглашены всей команде.</li><li><strong>Ваш ник видят все</strong> в комнате ожидания, а также сколько человек уже проголосовало (но не за кого).</li><li><strong>Ваши данные.</strong> Мы храним только ваш ник и анонимные бюллетени, только для этого внутреннего голосования компании, и никому их не передаём. Ники удаляются, когда начинается новый раунд; можно попросить администратора удалить ваш ник раньше.</li></ol>",
      errNick: "Впишите никнейм (до 32 символов).", errAgree: "Сначала поставьте галочку «Соглашаюсь с правилами».", errTaken: "Этот никнейм уже занят, выберите другой.",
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
      boardHint: "Перетащите людей на поле: <strong>чем выше, тем лучше</strong>. Кого не знаете, оставьте в середине, в «Не знаю». Положение по горизонтали не важно.",
      noIdea: "Не знаю / не работаю с ними", rated: "Оценено: {a} из {b}", submit: "Отправить", saving: "Сохраняем…",
      needOne: "Поставьте на поле хотя бы одного человека (выше или ниже «Не знаю»).",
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
      agreeHtml: "<a href=\"#\" data-rules>Ережелермен</a> келісемін",
      rulesTitle: "Ережелер", close: "Жабу",
      rulesHtml: "<ol><li><strong>Дауыс беру анонимді.</strong> Кім қалай дауыс бергенін ешкім көрмейді: бюллетеньдер лақап аттардан бөлек сақталады және сізбен байланыстырылмайды.</li><li><strong>Нәтижелер барлығына көрсетіледі.</strong> Әр адамның қорытынды баллдары мен рейтингі бүкіл командаға жарияланады.</li><li><strong>Лақап атыңызды</strong> күту бөлмесіндегі барлығы көреді, сондай-ақ қанша адам дауыс бергенін (бірақ кімге екенін емес).</li><li><strong>Сіздің деректеріңіз.</strong> Біз тек лақап атыңызды және анонимді бюллетеньдерді, тек осы ішкі компаниялық дауыс беру үшін сақтаймыз және ешкімге бермейміз. Лақап аттар жаңа раунд басталғанда өшіріледі; әкімшіден лақап атыңызды ертерек өшіруді сұрай аласыз.</li></ol>",
      errNick: "Лақап атты енгізіңіз (32 таңбаға дейін).", errAgree: "Алдымен «Ережелермен келісемін» белгісін қойыңыз.", errTaken: "Бұл лақап ат бос емес, басқасын таңдаңыз.",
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
      boardHint: "Адамдарды алаңға сүйреңіз: <strong>неғұрлым жоғары болса, соғұрлым жақсы</strong>. Танымайтын адамдарды ортада, «Білмеймін» бөлігінде қалдырыңыз. Көлденең орналасудың маңызы жоқ.",
      noIdea: "Білмеймін / бірге жұмыс істемеймін", rated: "Бағаланды: {b} ішінен {a}", submit: "Жіберу", saving: "Сақталуда…",
      needOne: "Алаңға кемінде бір адамды қойыңыз («Білмеймін» бөлігінен жоғары немесе төмен).",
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
