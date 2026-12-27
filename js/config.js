(function () {
  // One team, six polls. Every poll ranks the same people (see js/people.js).
  const POLLS = [
    ["speed", "Speed at work", "Periodic updates, reaction to posts, fast answers to your questions, etc."],
    ["comm", "Communication", "Nice, friendly, help as much as you ask, always ready for help."],
    ["nobug", "No-bug guarantee", "Closing tasks and mostly none of them have obvious bugs."],
    ["amount", "Amount of work", "Person produces a huge amount of work (huge big tasks, or a lot of small tasks)."],
    ["punct", "Punctuality", "Person is always online during working hours and helps later on rare urgent requests."],
    ["ai", "AI skills", "Person uses AI and agents in daily work."],
  ];

  const TEAMS = {};
  for (const [id, name, desc] of POLLS) {
    TEAMS[id] = { name, desc, short: name, members: [] };
  }

  const cfg = (window.POLL_CONFIG = {
    TITLE: "Choose the BEST",
    SUBTITLE: "",
    TEAMS,
    ROSTER: [], // everyone, in ballot order, including people who left
    PEOPLE2: [], // version 2: [{name, group, idx}], part-time people included
    AVATARS: {}, // name -> photo; without one (or if it fails to load) initials are shown
    // people: [{name, photo?, left?, gone?, group?}] in ballot order, see api/people.js.
    setPeople(people) {
      cfg.ROSTER = people.map((p) => p.name);
      cfg.AVATARS = Object.fromEntries(people.filter((p) => p.photo).map((p) => [p.name, p.photo]));
      cfg.PEOPLE2 = people
        .map((p, idx) => ({ name: p.name, group: p.group || "t", idx, gone: p.gone === undefined ? !!p.left : p.gone }))
        .filter((p) => !p.gone);
      const members = people.filter((p) => !p.left).map((p) => p.name);
      for (const id in TEAMS) TEAMS[id].members = members;
    },
  });
  cfg.setPeople(window.POLL_ROSTER);
})();
