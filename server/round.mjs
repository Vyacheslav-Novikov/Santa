function randomIndex(bound) {
  const bytes = new Uint8Array(1);
  const limit = 256 - (256 % bound);
  do {
    crypto.getRandomValues(bytes);
  } while (bytes[0] >= limit);
  return bytes[0] % bound;
}

export function drawAssignments(players) {
  const recipients = [...players];
  do {
    for (let index = recipients.length - 1; index > 0; index--) {
      const swap = randomIndex(index + 1);
      [recipients[index], recipients[swap]] = [recipients[swap], recipients[index]];
    }
  } while (players.some((player, index) => player.pair === recipients[index].pair));

  return Object.fromEntries(players.map((player, index) => [player.id, recipients[index].id]));
}
