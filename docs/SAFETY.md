# What the software says about live and dead

This software shows a model of an electrical system. It does not measure anything. **No colour, word or picture in it tells you that equipment may be touched.** Test for absence of voltage, with the right tester and the procedure of your site, every time.

This page says what the states mean, what the software never does, and why. The rules bind every unit, pane, pack and text in this repository.

## The states

| Shown | Means | Does not mean |
| --- | --- | --- |
| **Live** (red) | In the model, a path of closed devices leads from a source that is on to this point. | The real point has been measured. |
| **De-energized** (green) | In the model, no source reaches this point. | There is no voltage at the real point. |
| **Backfed** (orange) | The point is live from its load side. | |
| **Unknown** (grey) | Another system does not know a position or a state, and this point depends on it. Or the drawing shows no source for it. | It is probably de-energized. |

Red is closed and live, green is open and de-energized. That is the convention of the power industry in North America, and the opposite of a traffic light. For that reason colour never stands alone: there is always a word or a shape with it.

## Why "de-energized in the model" is weaker than it sounds

The model knows what the drawing says. It cannot know

- that the drawing is old, or that the import read a line wrong;
- that a breaker shows open and has a welded contact;
- a temporary cable, a portable generator, a second source that nobody drew;
- control power, space heaters and instrument circuits from another panel;
- charge in capacitors, in batteries, in a long cable, or voltage induced by the cable beside it.

A battery, a rectifier output and the line side of an open main stay live when "everything is off". The model shows these where the document has them.

## What is not known stays not known

**The rule.** An item is shown as de-energized only if it is de-energized in every history that fits what the feed has said. It is shown as live only if it is live in every such history. Everything else is unknown.

A breaker of which a feed knows nothing makes more unknown than what lies behind it. While nobody knew it, a transfer switch may have moved, an engine may have started, a UPS may have emptied its battery. When the reading comes back, it says where the breaker stands. It does not say what the others did in the meantime.

### The site has a past

When a feed begins, the model knows nothing of what the site did before: whether a transfer switch stands on its generator, whether an engine runs, how full a battery is. So with the first message that tells a position or a state, **every automatic device is in doubt until it has settled, and every battery is between empty and full.** The same is so

- when a feed ended and begins again;
- when the model is reset or a saved state is restored while a feed runs;
- when the page slept for more than two minutes while a feed ran.

What no device moves by itself is taken for granted as it was drawn or last operated: a breaker, a switch or a utility that the feed says nothing about, the mode that a person gave to a device, the power of the loads that the drawing gives, and the fuel in a tank. **If one of them is different on site, the model is wrong, and nothing here can tell.** Send every position that you have.

While a feed runs, the model runs in real time. It cannot be paused or run faster, and it makes up for the time in which the timers of a page did not run.

### How the rule is kept

The model runs the plant once, as if everything were still as it was last known. Beside it, it keeps a list of the devices that may have done something else. The network is then solved twice more: once with only what is certain (every doubtful device open, every doubtful source off), and once with everything that is possible (every doubtful device closed, every doubtful source on). A closed device or a source more never takes power away, so the truth lies between the two. Live in the first is live. Dead in the second is de-energized. The rest is unknown.

1. **A device comes on the list** when it goes by something that is not certain: a transfer switch or a UPS by its inputs, a generator by the switches that call for it, a tie scheme by its two supplies, a static switch by its two sources. From then on it may stand in any position that it has.
2. **A device leaves the list** when what it goes by has been certain, and the same, for so long that it ends in one position from wherever it may have been. A test tries this from every state of the device.
3. **A battery** in doubt has a least and a most charge. The least falls as fast as the largest load that may be on it can empty it. The most rises as fast as the battery can fill, and falls with the smallest load that is certainly on it. It counts as charged while the least is above zero, and as empty only when the most is zero.
4. **A load without a power in the drawing** may draw nothing, and it may draw as much as the UPS or the generator before it is rated for, each such load by itself and beside the loads that are known. So a battery may be empty as early as at full load, and full as late as without any. This holds without a feed too. **A single load that is larger than its UPS is not covered:** there the battery may be empty while the model still shows its load live, until a battery at full load would be empty. After that the load is unknown.
5. **A battery that the drawing does not describe is a guess.** Without `runtimeMin` the model takes 5 minutes at full load, and without a rating a UPS of 500 kVA. A rating in kVA alone does not describe it either, because 100 kVA may be 80 kW or 100. A battery behind two UPS is described only when both of them are. What hangs on such a UPS is shown live for that time, and unknown after it. No time ends that, with a feed or without one, and it is not called de-energized, because the real battery may last longer. Only a person who takes the readings as they are (see below) makes it so. **The real battery may also be empty earlier, and then the load is dead while the model shows it live.** Its charge is not shown unless the model has it full. While the model fills it, the power before its UPS is not known. **After that the real one may still be charging, and then the power shown there is too low by that much.** Give the time and the rating in kW for every UPS. The list of problems names those that lack one.
6. **A power** is shown only when it is the same in every history. It is not known at a line, a breaker or a source on which a load without a power hangs, before a UPS whose mode, charge or return to its input is in doubt, before a UPS that takes its input from anything in doubt while its battery may not be full, and before both sources of a static or transfer switch in doubt, all the way up. A line that certainly carries nothing has 0 kW, and that is known.
7. **A source is named** only when it feeds the item for certain. A command is refused only for a reason that is certain.

The list is a part of the saved state. While a feed runs, neither a restore nor fewer missing readings make it shorter, and after a restore every device has to settle anew. Without a feed there is no site that went on by itself: the model goes back to the saved state, with the list that was saved in it.

### A reading that is too old

A reading turns to unknown when it is older than a limit, 30 seconds unless the feed is set otherwise. What it stood for may have changed right after it was last true. So the model goes back to that moment and runs again from there without the reading: the timers of the devices, the batteries and the fuel count from then on, and not from the moment at which the reading was called old. It goes back five minutes at the most. For a reading that was true longer ago than that, everything is in doubt as at the start of a feed.

The same is done when full messages stop for more than 5 seconds and the next one brings another value: the change may have happened anywhere in that time.

**What the feed does not tell in time leaves no trace.** Until a reading is too old, the model believes it. A supply that goes and comes back between two messages is not seen. A transfer switch may have moved because of it and may be counting its minutes on the generator, while the model shows it on its normal source. No rule here can repair that. A feed has to send a change when it happens.

### Whose clock

A message may say when its readings were taken. That time never counts as later than the moment at which the message came in, so a sender whose clock runs ahead cannot make a reading stay young or shut out the ones that follow. Of two readings of one item the one with the later time counts. Which of two items spoke first is compared only inside one message. Between messages the order of arrival decides, because two senders may have two clocks.

One case is left: when the clock of a sender is set back, its next messages look older than those it sent before. They are left out until its clock has caught up or the old readings are too old, and then those items are unknown. Until then the old reading is shown as if it were true, for up to 30 seconds.

### How far an unknown item reaches

- An unknown breaker or switch is taken as open and as closed. What another certain path feeds stays live.
- An unknown source, transfer switch, UPS, transformer, distribution unit, bus or load may be live and may be dead at its own terminals. Power that comes to it for certain keeps its line side live and ends there.
- What gets its power only through an unknown item is unknown, on its load side as far as the next certain source, and on its line side as far as power could come back.
- So with one of two distribution units unknown, the rack behind both has one cord live and one cord unknown. It is live, and nobody can say that it has both feeds.

### When it is certain again

Counted from the moment at which the readings are back and stay the same:

| Device | Time |
| --- | --- |
| Transfer switch, its normal source lost and the other one good | 5 s until its position is certain |
| Transfer switch, its normal source good | 23 s until its position is certain, 55 s until it has certainly stopped calling for its generator |
| Generator | 24 s until it certainly runs, 40 s until it is certainly on its bus, 32 s until it certainly stands still |
| UPS with a good input | 21 s, and 10 s more for each UPS before it on the same generator |
| UPS without an input, and its battery certainly holds something | less than a second |
| UPS without an input, and its battery may be empty | until a full battery would be empty, at the smallest load that is certainly on it. Never for a battery that the drawing does not describe (rule 5) |
| Tie scheme that the feed says nothing about | its own delay and return time, and 2 s |

These times follow one another, since a generator waits for its transfer switches, a UPS for its generator, and a transfer switch for the one before it. With one transfer switch the last item is certain after 87 s, with two in a row after 110 s, with three after 133 s. `Plant.waits()` adds them up for the plant as it stands. It gives the seconds for what settles by itself, and names everything else with its reason. The panel of the plant and the list of findings say the same. The times were measured on the samples, from the first message of a feed that tells every breaker, with everything as drawn:

| Sample | Every item is live or de-energized for certain after |
| --- | --- |
| `data-hall-2n` | 87 s |
| `commercial-service` | 87 s |
| `server-room` | 87 s |
| `industrial-mv` | at once: it has no device that acts by itself except the tie scheme, and the feed tells its breakers |

The items behind a transfer switch are certain after 23 s, those behind a UPS after 54 s at the most. The last ones are the generators, of which it takes 87 s to know that they stand still. After a gap in the feed it takes the same time. What takes longer:

- **An item behind a UPS that has lost its input.** The battery may have been empty from the start, and it may have been full. The item is unknown until a full one would be empty. That is 5 to 6 minutes for a battery of 5 minutes near full load, and 22 minutes for UPS-A of `data-hall-2n`, which carries little more than a quarter of its rating. A UPS that certainly carries next to nothing keeps its battery longest: 12 hours for one of 10 minutes, as in `server-room` with the breakers before both UPS open. While the input is there, the item is live whatever the battery holds. For a battery that the drawing does not describe no time settles it: that takes the input, or a reading.
- **The charge of a battery** stays between its least and its most until it is full or empty: 50 minutes for a battery of 5 minutes. The time left on battery is not shown until then.
- **A static switch between two good sources** gives power from either. Which one it stands on shows when one of them is lost, or when somebody transfers it. What it feeds is live.
- **A transfer switch in manual** moves for nobody but the person at its handle, so no time tells where it stands. A manual transfer in the model, to a source that is certainly there, ends the doubt about its position; so does the mode automatic. In manual on the emergency source with a good normal source, whether it still calls for its generator stays unknown.
- **The own breaker of a generator that a person told to be open.** The model takes it that it stays open until a person closes it, also if it stood open already. If the control on site closes it again, a reading has to say so.
- **The own breaker of a generator that is drawn closed.** The controller leaves it open after a run. While the set stands still, nobody knows whether it has run since it was drawn. This shows when the set runs next.
- **A tie scheme of which the feed gives only some breakers.** At the start of a feed the others are taken for granted, once the scheme had the time to bring them there: a main closed on its own supply, the tie open between two such mains. After a gap, or when one of its breakers moves in that time, it never settles by itself, because people on site may have stopped it half way. It needs a reading of the others, or an interlock that keeps them open.
- **A supply that the feed calls dead while the model finds it live**, such as a utility that is lost on site while the model still has it on. What hangs on it stays unknown until the two agree: the feed calls it energized again, or somebody switches it off in the model.
- **What the feed has disproved** (see below) stays unknown until a reading or a command says otherwise.

The button **Take the present readings as they are** ends the wait at once, for all of them. From then on every device stands where the model has it. Nothing in the software can tell whether that is so. A person decides it, and it stands in the list of events.

### What the rule does not cover

A history fits when the drawing is right, when the readings that are there now are right, when the devices work as the model has them, and when nobody on site operates something that the feed says nothing about. If somebody opens a breaker that has no reading, the model shows it closed until the feed says something that cannot be so.

An item from which no source can be reached, even with every device closed, is unknown as well: "No source is drawn for it." Somebody left the source out of the drawing. That says nothing about the item.

## When another system sends its state

A live feed can override the model, and the item then says where its state came from and how old it is.

- **The feed says dead, and the model finds a source.** The item is shown **live**, with a warning that says who says what. Of the two mistakes, that is the one that nobody is hurt by. But the reading is taken seriously: what the model only took for granted on the way there is unknown from then on. That is a utility without a reading, a breaker without a reading, or a device that is not in automatic. So when the feed reports a main bus as dead, the utility may be lost, the generator may run, and nothing else counts as live because of that bus.
- **The feed says energized, and the model finds no source, whatever is possible.** The item is live, and it is a source for what it feeds. What the model took for granted on the way there is unknown. A UPS does not count it as its input where the UPS could be the one that feeds it. An open breaker has two sides, and the feed does not say which one it means: the breaker is live, and each of its sides is unknown, unless the model has a certain source on one of them.
- **Only what a message names is said anew.** When the model loses the source of an item that the feed called energized, that word may be older than the loss, and the item is unknown. It stays so until a message names the item again. A word with a time of its own that is older than the loss is no news, however late it comes or how often it is repeated.
- **A word that the feed takes back within 5 seconds was only late**, and what it made unknown is as before. That holds only for "dead" and then "energized" with nothing between them. When the feed called the item unknown in between, or when an automatic device on the way could have moved to another supply in that time, the supply may really have been lost, and what the word made unknown stays unknown.
- **The feed says energized, and something that is possible explains it.** Then the item is live by that, and the word adds no source of its own. The devices before and behind it settle as they would without the word.
- **Energized now does not say that there was no break.** A UPS or a static switch moves when its supply is gone for an instant. While it has nothing but the word of the feed for its supply, the position of the device is unknown. That it gives power is not.
- **The feed ends.** Then the plant is a model again. Every device goes on from where the model has it, and the list of events says so. That goes for a static switch too that moved only because the battery of a guess was spent. What the drawing leaves open stays open: the charge of a battery that it does not describe, or behind which a load has no power, and the fuel of the generators before them.

## What the software never does

1. It never says or suggests that something may be touched or worked on, that it is `isolated`, or that it is `verified dead`.
2. It never works out where to isolate, which locks to hang, or in which order. It holds no permits.
3. It shows a number of locks only when another system reports it for that device. It shows the number and draws no conclusion from it.
4. It never calculates incident energy or an arc flash boundary. It shows values that stand in the document, and only with the name of the study they come from.
5. It never invents a reading. A value that the model does not have is a dash or is not there.
6. It never sends a command to real equipment. A feed is read only.

A procedure in the viewer is a text of your site, shown at the right place. The words "Matches the model" at a step say that the *model* is in the state that the step expects.

## Where the times of the model come from

The model of a UPS on a generator is a plain one: it holds for a set of the right size and takes no account of the settings on site.

| In the model | Value | Source |
| --- | --- | --- |
| Dip of a generator at full load in one step | 20 % of the voltage, 10 % of the frequency, back within 6 s | ISO 8528-5:2018, table 4, class G2, as printed in Cummins white paper 0058623, table 1 |
| Input that the rectifier of a UPS takes | +15 % to -20 % | Mitsubishi Electric U-ENS00082, 2.1.3; Toshiba 61480-018, page 31 |
| Time that a returned input must be good | 10 s | Vertiv Liebert EXL S1 user manual, EMEA revision 14, rectifier hold-off: 10 s, 1 to 90 s can be set. The 480 V manual 10H52264UM60 has 1 s, and 1 to 180 s |
| Time in which the load moves from battery to input | 10 s, one UPS after the other on one generator | Mitsubishi Electric U-ENS00082, 2.1.3 (1 to 60 s); Vertiv Liebert EXL manual, table 7 (1 to 30 s) |
| Recharge of a battery | ten times the discharge at full load | ABB TLE UL S2 data sheet, page 12 |

## Why so strict

Someone will look at this on a tablet, in front of an open cabinet, at the end of a shift. A green box and the word "safe" is all it takes. The software cannot know what is true in that room, so it must not sound as if it does.

The question where to isolate is the same one in another form. A list that is right for the drawing and wrong for the building looks exactly like a good list.

## How this is kept

- `packages/core/tests/hidden.test.ts` runs two plants of one drawing. One is the site. The other hears of it only through a feed with gaps, old readings and wrong guesses. Nothing may be de-energized in the second that is live in the first, and nothing live that is dead. It takes all samples and random plants.
- `packages/session/tests/hidden.test.ts` does the same with a whole page. The feed begins some time after the site did, timers fire late, the page sleeps, messages come late or not at all, and the model is reset and restored while the feed runs. `packages/session/tests/feed-past.test.ts` has each of these by itself, and the times of the samples.
- `packages/core/tests/doubt.test.ts` tries the times above from every state of the devices. `packages/core/tests/waits.test.ts` holds the promised times against what the plant then does. `packages/core/tests/unknown.test.ts` puts a plant with an unknown device beside one for each position that it may have.
- Tests in `packages/session` hold the rule for a feed that disagrees.

If you find a text or a picture that could mislead someone about live and dead, report it as a bug of the highest rank, also if the wording is correct.
