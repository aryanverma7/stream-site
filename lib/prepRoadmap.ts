/**
 * The interview-prep roadmap for /prep, as typed data. Progress is stored by
 * id (`lib/usePrep.ts`), so ids must never change once used: rename a title
 * freely, never an id. `prepRoadmap.test.ts` checks every id is unique.
 *
 * Videos come only from `prepVideos.json`: each one was looked up on YouTube
 * and its id checked (oEmbed gave the real title and channel). A block with no
 * entry there has no videos; never add a guessed video or a YouTube search.
 * Problems get NeetCode's solution video from the same file when one was found.
 *
 * Company tags come only from `prepCompanies.json`, LeetCode's own company tags
 * from a public dataset (`scripts/prep_companies.py` regenerates it). A problem
 * missing from it has no tags; never write a tag by hand.
 *
 * Block hours come only from `prepHours.json` (by block id).
 */

import VIDEOS from "./prepVideos.json";
import HOURS from "./prepHours.json";
import COMPANIES from "./prepCompanies.json";

export type Difficulty = "E" | "M" | "H";

export interface Video {
  id: string;
  channel: string;
  title: string;
  /** A verified https://www.youtube.com/watch?v= link. */
  url: string;
}

export interface Problem {
  id: string;
  num: number;
  slug: string;
  title: string;
  difficulty: Difficulty;
  pattern: string;
  companies: string[];
  /** NeetCode's solution video, when one was verified. */
  video?: Video;
  /** A free copy of a LeetCode Premium problem; otherwise the leetcode.com page is used. */
  url?: string;
}

export interface Block {
  id: string;
  title: string;
  topic: string;
  hours: number;
  videos: Video[];
  problems: Problem[];
  /** shown where the video list would be, e.g. when no verified video exists */
  note?: string;
}

export interface Week {
  id: string;
  title: string;
  blocks: Block[];
}

export interface Phase {
  id: string;
  title: string;
  weeks: Week[];
}

type P = [num: number, slug: string, title: string, difficulty: Difficulty];
const TAGS = COMPANIES.problems as Record<string, string[]>;
type Found = { id: string; url: string; title: string; channel: string };
const FOUND = VIDEOS as { blocks: Record<string, Found[]>; problems: Record<string, Found> };
const BLOCK_HOURS = HOURS as Record<string, number>;

/** LeetCode Premium problems, linked to NeetCode's free copy instead. */
export const PREMIUM: Record<number, string> = {
  252: "https://neetcode.io/problems/meeting-schedule/question",
  253: "https://neetcode.io/problems/meeting-schedule-ii/question",
  261: "https://neetcode.io/problems/valid-tree/question",
  323: "https://neetcode.io/problems/count-connected-components/question",
};

function block(id: string, title: string, topic: string, problems: P[] = []): Block {
  const hours = BLOCK_HOURS[id];
  if (!hours) throw new Error(`no hours for block ${id} in prepHours.json`);
  return {
    id,
    title,
    topic,
    hours,
    videos: (FOUND.blocks[id] ?? []).map(({ id: yt, url, title: t, channel }) => ({ id: `${id}-yt-${yt}`, channel, title: t, url })),
    problems: problems.map(([num, slug, t, difficulty]) => {
      const v = FOUND.problems[num];
      return {
        id: `lc-${num}`,
        num,
        slug,
        title: t,
        difficulty,
        pattern: topic,
        companies: TAGS[num] ?? [],
        video: v && { id: `lc-${num}-video`, channel: v.channel, title: v.title, url: v.url },
        ...(PREMIUM[num] && { url: PREMIUM[num] }),
      };
    }),
  };
}

/**
 * A short note on what a video is for, shown after its link. With no block
 * it is a problem's own (NeetCode) solution video.
 */
export function videoNote(v: Video, block?: Pick<Block, "title" | "topic">): string {
  if (!block) return "Solution video: only after 30 min stuck.";
  if (block.topic === "LLD") return "Walkthrough video: code it yourself after.";
  if (block.topic === "System design") return block.title.startsWith("Design: ") ? "Design walkthrough video." : "Explainer video.";
  return "Theory video.";
}

const sdBasics = (id: string, title: string) => block(id, title, "System design");
const sdDesign = (id: string, title: string) => block(id, `Design: ${title}`, "System design");
const lldBlock = (id: string, title: string) => block(id, title, "LLD");
const contest = (n: number, title = "Two timed LeetCode contests (weekly + biweekly)") =>
  block(`dsa-contest-${String(n).padStart(2, "0")}`, title, "Contests");
const weekly = (n: number) => contest(n, "Weekly LeetCode contest, timed, then upsolve one missed problem");
const MOCK_WHERE = "(Pramp, interviewing.io or a friend)";
const mock = (n: number, kind: string) => block(`mock-${String(n).padStart(2, "0")}`, `Mock interview ${n}${kind} ${MOCK_WHERE}`, "Mocks");

export const ROADMAP: Phase[] = [
  {
    id: "p1",
    title: "DSA foundations",
    weeks: [
      {
        id: "w01",
        title: "Big-O, arrays, two pointers",
        blocks: [
          block("dsa-bigo-01", "Big-O and how to practise", "Arrays & hashing"),
          block("dsa-sort-01", "Sorting: merge sort and quick sort", "Sorting", [
            [75, "sort-colors", "Sort Colors", "M"],
            [912, "sort-an-array", "Sort an Array", "M"],
          ]),
          block("dsa-arrays-01", "Arrays and hashing", "Arrays & hashing", [
            [1, "two-sum", "Two Sum", "E"],
            [217, "contains-duplicate", "Contains Duplicate", "E"],
            [242, "valid-anagram", "Valid Anagram", "E"],
            [49, "group-anagrams", "Group Anagrams", "M"],
            [347, "top-k-frequent-elements", "Top K Frequent Elements", "M"],
            [238, "product-of-array-except-self", "Product of Array Except Self", "M"],
            [36, "valid-sudoku", "Valid Sudoku", "M"],
            [128, "longest-consecutive-sequence", "Longest Consecutive Sequence", "M"],
            [560, "subarray-sum-equals-k", "Subarray Sum Equals K", "M"],
            [380, "insert-delete-getrandom-o1", "Insert Delete GetRandom O(1)", "M"],
          ]),
          block("dsa-matrix-01", "2D arrays and matrices", "Arrays & hashing", [
            [48, "rotate-image", "Rotate Image", "M"],
            [54, "spiral-matrix", "Spiral Matrix", "M"],
            [73, "set-matrix-zeroes", "Set Matrix Zeroes", "M"],
          ]),
          block("dsa-twoptr-01", "Two pointers", "Two pointers", [
            [125, "valid-palindrome", "Valid Palindrome", "E"],
            [167, "two-sum-ii-input-array-is-sorted", "Two Sum II", "M"],
            [15, "3sum", "3Sum", "M"],
            [11, "container-with-most-water", "Container With Most Water", "M"],
          ]),
          sdBasics("sd-basics-01", "Scaling basics: vertical vs horizontal, stateless services"),
          block("beh-resume-01", "Resume rewrite: put a number on every bullet (before you apply)", "Behavioural"),
        ],
      },
      {
        id: "w02",
        title: "Sliding window, stack, binary search",
        blocks: [
          block("dsa-window-01", "Sliding window", "Sliding window", [
            [121, "best-time-to-buy-and-sell-stock", "Best Time to Buy and Sell Stock", "E"],
            [3, "longest-substring-without-repeating-characters", "Longest Substring Without Repeating Characters", "M"],
            [424, "longest-repeating-character-replacement", "Longest Repeating Character Replacement", "M"],
            [567, "permutation-in-string", "Permutation in String", "M"],
          ]),
          block("dsa-stack-01", "Stack", "Stack", [
            [20, "valid-parentheses", "Valid Parentheses", "E"],
            [155, "min-stack", "Min Stack", "M"],
            [150, "evaluate-reverse-polish-notation", "Evaluate Reverse Polish Notation", "M"],
            [739, "daily-temperatures", "Daily Temperatures", "M"],
          ]),
          block("dsa-bsearch-01", "Binary search", "Binary search", [
            [704, "binary-search", "Binary Search", "E"],
            [74, "search-a-2d-matrix", "Search a 2D Matrix", "M"],
            [875, "koko-eating-bananas", "Koko Eating Bananas", "M"],
            [153, "find-minimum-in-rotated-sorted-array", "Find Minimum in Rotated Sorted Array", "M"],
            [33, "search-in-rotated-sorted-array", "Search in Rotated Sorted Array", "M"],
            [981, "time-based-key-value-store", "Time Based Key-Value Store", "M"],
          ]),
          sdBasics("sd-caching-01", "Caching and CDNs"),
        ],
      },
      {
        id: "w03",
        title: "Linked lists, trees I",
        blocks: [
          block("dsa-recursion-01", "Recursion basics", "Recursion"),
          block("dsa-list-01", "Linked list", "Linked list", [
            [206, "reverse-linked-list", "Reverse Linked List", "E"],
            [21, "merge-two-sorted-lists", "Merge Two Sorted Lists", "E"],
            [141, "linked-list-cycle", "Linked List Cycle", "E"],
            [143, "reorder-list", "Reorder List", "M"],
            [19, "remove-nth-node-from-end-of-list", "Remove Nth Node From End of List", "M"],
            [138, "copy-list-with-random-pointer", "Copy List with Random Pointer", "M"],
            [2, "add-two-numbers", "Add Two Numbers", "M"],
            [287, "find-the-duplicate-number", "Find the Duplicate Number", "M"],
            [146, "lru-cache", "LRU Cache", "M"],
          ]),
          block("dsa-trees-01", "Trees I: traversal and recursion", "Trees", [
            [226, "invert-binary-tree", "Invert Binary Tree", "E"],
            [104, "maximum-depth-of-binary-tree", "Maximum Depth of Binary Tree", "E"],
            [543, "diameter-of-binary-tree", "Diameter of Binary Tree", "E"],
            [110, "balanced-binary-tree", "Balanced Binary Tree", "E"],
            [100, "same-tree", "Same Tree", "E"],
            [572, "subtree-of-another-tree", "Subtree of Another Tree", "E"],
          ]),
          sdBasics("sd-lb-01", "Load balancing"),
        ],
      },
      {
        id: "w04",
        title: "Trees II, tries, heaps",
        blocks: [
          block("dsa-trees-02", "Trees II: BST and BFS", "Trees", [
            [235, "lowest-common-ancestor-of-a-binary-search-tree", "Lowest Common Ancestor of a BST", "M"],
            [102, "binary-tree-level-order-traversal", "Binary Tree Level Order Traversal", "M"],
            [199, "binary-tree-right-side-view", "Binary Tree Right Side View", "M"],
            [1448, "count-good-nodes-in-binary-tree", "Count Good Nodes in Binary Tree", "M"],
            [98, "validate-binary-search-tree", "Validate Binary Search Tree", "M"],
            [230, "kth-smallest-element-in-a-bst", "Kth Smallest Element in a BST", "M"],
            [105, "construct-binary-tree-from-preorder-and-inorder-traversal", "Construct Binary Tree from Preorder and Inorder", "M"],
            [236, "lowest-common-ancestor-of-a-binary-tree", "Lowest Common Ancestor of a Binary Tree", "M"],
          ]),
          block("dsa-tries-01", "Tries", "Tries", [
            [208, "implement-trie-prefix-tree", "Implement Trie (Prefix Tree)", "M"],
            [211, "design-add-and-search-words-data-structure", "Design Add and Search Words Data Structure", "M"],
          ]),
          block("dsa-heap-01", "Heap / priority queue", "Heap", [
            [703, "kth-largest-element-in-a-stream", "Kth Largest Element in a Stream", "E"],
            [1046, "last-stone-weight", "Last Stone Weight", "E"],
            [973, "k-closest-points-to-origin", "K Closest Points to Origin", "M"],
            [215, "kth-largest-element-in-an-array", "Kth Largest Element in an Array", "M"],
            [621, "task-scheduler", "Task Scheduler", "M"],
            [355, "design-twitter", "Design Twitter", "M"],
          ]),
          sdBasics("sd-db-01", "Databases: SQL vs NoSQL, and indexes"),
          sdBasics("sd-data-01", "Sharding, replication and consistent hashing"),
        ],
      },
      {
        id: "w05",
        title: "Backtracking, graphs I",
        blocks: [
          block("dsa-backtrack-01", "Backtracking", "Backtracking", [
            [78, "subsets", "Subsets", "M"],
            [39, "combination-sum", "Combination Sum", "M"],
            [46, "permutations", "Permutations", "M"],
            [90, "subsets-ii", "Subsets II", "M"],
            [40, "combination-sum-ii", "Combination Sum II", "M"],
            [79, "word-search", "Word Search", "M"],
            [131, "palindrome-partitioning", "Palindrome Partitioning", "M"],
            [17, "letter-combinations-of-a-phone-number", "Letter Combinations of a Phone Number", "M"],
          ]),
          block("dsa-graphs-01", "Graphs I: BFS and DFS on grids", "Graphs", [
            [200, "number-of-islands", "Number of Islands", "M"],
            [133, "clone-graph", "Clone Graph", "M"],
            [695, "max-area-of-island", "Max Area of Island", "M"],
            [417, "pacific-atlantic-water-flow", "Pacific Atlantic Water Flow", "M"],
            [130, "surrounded-regions", "Surrounded Regions", "M"],
            [994, "rotting-oranges", "Rotting Oranges", "M"],
          ]),
          sdBasics("sd-cap-01", "CAP theorem and consistency models"),
        ],
      },
      {
        id: "w06",
        title: "Graphs II, 1-D DP",
        blocks: [
          block("dsa-graphs-02", "Graphs II: topo sort, union find, shortest paths, MST", "Graphs", [
            [207, "course-schedule", "Course Schedule", "M"],
            [210, "course-schedule-ii", "Course Schedule II", "M"],
            [684, "redundant-connection", "Redundant Connection", "M"],
            [323, "number-of-connected-components-in-an-undirected-graph", "Number of Connected Components", "M"],
            [261, "graph-valid-tree", "Graph Valid Tree", "M"],
            [743, "network-delay-time", "Network Delay Time", "M"],
            [787, "cheapest-flights-within-k-stops", "Cheapest Flights Within K Stops", "M"],
            [1584, "min-cost-to-connect-all-points", "Min Cost to Connect All Points", "M"],
          ]),
          block("dsa-dp1-01", "1-D dynamic programming", "1-D DP", [
            [70, "climbing-stairs", "Climbing Stairs", "E"],
            [746, "min-cost-climbing-stairs", "Min Cost Climbing Stairs", "E"],
            [198, "house-robber", "House Robber", "M"],
            [213, "house-robber-ii", "House Robber II", "M"],
            [5, "longest-palindromic-substring", "Longest Palindromic Substring", "M"],
            [647, "palindromic-substrings", "Palindromic Substrings", "M"],
            [91, "decode-ways", "Decode Ways", "M"],
            [322, "coin-change", "Coin Change", "M"],
            [152, "maximum-product-subarray", "Maximum Product Subarray", "M"],
            [139, "word-break", "Word Break", "M"],
            [300, "longest-increasing-subsequence", "Longest Increasing Subsequence", "M"],
            [416, "partition-equal-subset-sum", "Partition Equal Subset Sum", "M"],
          ]),
          sdBasics("sd-queues-01", "Message queues and Kafka"),
        ],
      },
      {
        id: "w07",
        title: "2-D DP, greedy and intervals, bits",
        blocks: [
          block("dsa-dp2-01", "2-D dynamic programming", "2-D DP", [
            [62, "unique-paths", "Unique Paths", "M"],
            [1143, "longest-common-subsequence", "Longest Common Subsequence", "M"],
            [309, "best-time-to-buy-and-sell-stock-with-cooldown", "Best Time to Buy and Sell Stock with Cooldown", "M"],
            [518, "coin-change-ii", "Coin Change II", "M"],
            [494, "target-sum", "Target Sum", "M"],
            [97, "interleaving-string", "Interleaving String", "M"],
            [329, "longest-increasing-path-in-a-matrix", "Longest Increasing Path in a Matrix", "M"],
          ]),
          block("dsa-greedy-01", "Greedy and intervals", "Greedy & intervals", [
            [53, "maximum-subarray", "Maximum Subarray", "M"],
            [55, "jump-game", "Jump Game", "M"],
            [45, "jump-game-ii", "Jump Game II", "M"],
            [134, "gas-station", "Gas Station", "M"],
            [846, "hand-of-straights", "Hand of Straights", "M"],
            [435, "non-overlapping-intervals", "Non-overlapping Intervals", "M"],
            [57, "insert-interval", "Insert Interval", "M"],
            [56, "merge-intervals", "Merge Intervals", "M"],
            [252, "meeting-rooms", "Meeting Rooms", "E"],
            [253, "meeting-rooms-ii", "Meeting Rooms II", "M"],
          ]),
          block("dsa-bits-01", "Bit manipulation and math", "Bits & math", [
            [136, "single-number", "Single Number", "E"],
            [191, "number-of-1-bits", "Number of 1 Bits", "E"],
            [338, "counting-bits", "Counting Bits", "E"],
            [190, "reverse-bits", "Reverse Bits", "E"],
            [268, "missing-number", "Missing Number", "E"],
            [371, "sum-of-two-integers", "Sum of Two Integers", "M"],
            [7, "reverse-integer", "Reverse Integer", "M"],
            [202, "happy-number", "Happy Number", "E"],
            [50, "powx-n", "Pow(x, n)", "M"],
          ]),
        ],
      },
    ],
  },
  {
    id: "p2",
    title: "Hards, patterns, contests",
    weeks: [
      {
        id: "w08",
        title: "Hards: arrays, window, stack",
        blocks: [
          block("dsa-hard-01", "Hards: arrays, two pointers, window, stack", "Hards", [
            [42, "trapping-rain-water", "Trapping Rain Water", "H"],
            [76, "minimum-window-substring", "Minimum Window Substring", "H"],
            [239, "sliding-window-maximum", "Sliding Window Maximum", "H"],
            [84, "largest-rectangle-in-histogram", "Largest Rectangle in Histogram", "H"],
          ]),
          contest(1),
          contest(2),
        ],
      },
      {
        id: "w09",
        title: "Hards: binary search, lists, trees",
        blocks: [
          block("dsa-hard-02", "Hards: binary search, linked lists, trees", "Hards", [
            [4, "median-of-two-sorted-arrays", "Median of Two Sorted Arrays", "H"],
            [23, "merge-k-sorted-lists", "Merge k Sorted Lists", "H"],
            [25, "reverse-nodes-in-k-group", "Reverse Nodes in k-Group", "H"],
            [124, "binary-tree-maximum-path-sum", "Binary Tree Maximum Path Sum", "H"],
            [297, "serialize-and-deserialize-binary-tree", "Serialize and Deserialize Binary Tree", "H"],
          ]),
          contest(3),
        ],
      },
      {
        id: "w10",
        title: "Hards: tries, heaps, backtracking, graphs",
        blocks: [
          block("dsa-hard-03", "Hards: tries, heaps, backtracking", "Hards", [
            [212, "word-search-ii", "Word Search II", "H"],
            [295, "find-median-from-data-stream", "Find Median from Data Stream", "H"],
            [51, "n-queens", "N-Queens", "H"],
          ]),
          block("dsa-hard-04", "Hards: graphs", "Hards", [
            [127, "word-ladder", "Word Ladder", "H"],
            [778, "swim-in-rising-water", "Swim in Rising Water", "H"],
            [332, "reconstruct-itinerary", "Reconstruct Itinerary", "H"],
          ]),
          contest(4),
        ],
      },
      {
        id: "w11",
        title: "Hards: DP and intervals",
        blocks: [
          block("dsa-hard-05", "Hards: dynamic programming", "Hards", [
            [72, "edit-distance", "Edit Distance", "H"],
            [312, "burst-balloons", "Burst Balloons", "H"],
            [10, "regular-expression-matching", "Regular Expression Matching", "H"],
          ]),
          block("dsa-hard-06", "Hards: intervals", "Hards", [
            [1851, "minimum-interval-to-include-each-query", "Minimum Interval to Include Each Query", "H"],
          ]),
          contest(5),
        ],
      },
      {
        id: "w12",
        title: "Patterns and the revisit pile",
        blocks: [
          block("dsa-patterns-01", "Pattern sheet: write each topic's template from memory", "Patterns"),
          block("dsa-revise-01", "Re-solve 15 revisit problems, timed", "Patterns"),
          contest(6),
          contest(7),
          contest(8),
          mock(1, ": DSA"),
        ],
      },
    ],
  },
  {
    id: "p3",
    title: "LLD and system design",
    weeks: [
      {
        id: "w13",
        title: "SOLID and patterns",
        blocks: [
          block("apply-01", "Referrals and applications to your target companies", "Job search"),
          sdBasics("sd-framework-01", "How to run a system design interview, and estimation"),
          sdBasics("sd-api-01", "API design: REST, pagination, idempotency"),
          lldBlock("lld-solid-01", "SOLID principles"),
          lldBlock("lld-patterns-01", "Design patterns: strategy, observer, factory"),
          lldBlock("lld-patterns-02", "Design patterns: singleton, decorator"),
          sdDesign("sd-url-01", "a URL shortener"),
        ],
      },
      {
        id: "w14",
        title: "First LLD problems",
        blocks: [
          lldBlock("lld-concurrency-01", "Concurrency basics in C++: threads, locks, producer-consumer"),
          lldBlock("lld-parking-01", "Parking lot"),
          lldBlock("lld-lru-01", "LRU cache"),
          lldBlock("lld-elevator-01", "Elevator system"),
          sdDesign("sd-ratelimit-01", "a rate limiter"),
          sdDesign("sd-feed-01", "a news feed"),
        ],
      },
      {
        id: "w15",
        title: "LLD apps, chat and notifications",
        blocks: [
          lldBlock("lld-bms-01", "BookMyShow"),
          lldBlock("lld-splitwise-01", "Splitwise"),
          sdDesign("sd-chat-01", "a chat app (WhatsApp)"),
          sdDesign("sd-notify-01", "a notification system"),
        ],
      },
      {
        id: "w16",
        title: "Small LLDs, video and rides",
        blocks: [
          lldBlock("lld-snake-01", "Snake and Ladder"),
          lldBlock("lld-ratelimit-01", "Rate limiter"),
          lldBlock("lld-logger-01", "Logger"),
          sdDesign("sd-video-01", "YouTube / Netflix"),
          sdDesign("sd-uber-01", "Uber"),
          lldBlock("lld-machine-01", "Machine coding round 1: build one in 90 minutes, timed"),
          lldBlock("lld-machine-02", "Machine coding round 2: a new problem in 90 minutes, timed"),
        ],
      },
      {
        id: "w17",
        title: "Storage designs",
        blocks: [
          sdDesign("sd-dropbox-01", "Dropbox"),
          sdDesign("sd-typeahead-01", "search typeahead"),
          sdDesign("sd-kv-01", "a key-value store"),
          sdDesign("sd-payment-01", "a payment system"),
          mock(2, ": system design"),
        ],
      },
    ],
  },
  {
    id: "p4",
    title: "Behavioural and mocks",
    weeks: [
      {
        id: "w18",
        title: "Stories",
        blocks: [
          block("beh-stories-01", "STAR stories from Fidelity: conflict, failure, ownership, ambiguity", "Behavioural"),
          block("beh-stories-02", "STAR stories from Fidelity: leadership, deadline, mentoring, impact", "Behavioural"),
        ],
      },
      {
        id: "w19",
        title: "Mock interviews",
        blocks: [mock(3, ": DSA + machine coding"), mock(4, ": system design"), mock(5, ": behavioural")],
      },
    ],
  },
  {
    // Google-tagged Medium/Hard problems from prepCompanies.json's source, most
    // frequent in its six-month list first, none already above. No video unless
    // prepVideos.json has one. The last 4 weeks add a contest and two mocks each.
    id: "p5",
    title: "Google: frequent problems, contests and mocks",
    weeks: [
      {
        id: "w20",
        title: "Google: arrays and two pointers",
        blocks: [
          block("g-arrays-01", "Google arrays and two pointers", "Arrays & hashing", [
            [16, "3sum-closest", "3Sum Closest", "M"],
            [18, "4sum", "4Sum", "M"],
            [31, "next-permutation", "Next Permutation", "M"],
            [189, "rotate-array", "Rotate Array", "M"],
            [80, "remove-duplicates-from-sorted-array-ii", "Remove Duplicates from Sorted Array II", "M"],
            [122, "best-time-to-buy-and-sell-stock-ii", "Best Time to Buy and Sell Stock II", "M"],
            [442, "find-all-duplicates-in-an-array", "Find All Duplicates in an Array", "M"],
            [2149, "rearrange-array-elements-by-sign", "Rearrange Array Elements by Sign", "M"],
            [179, "largest-number", "Largest Number", "M"],
            [777, "swap-adjacent-in-lr-string", "Swap Adjacent in LR String", "M"],
            [41, "first-missing-positive", "First Missing Positive", "H"],
          ]),
        ],
      },
      {
        id: "w21",
        title: "Google: strings, math, sliding window",
        blocks: [
          block("g-strings-01", "Google strings and math", "Bits & math", [
            [8, "string-to-integer-atoi", "String to Integer (atoi)", "M"],
            [6, "zigzag-conversion", "Zigzag Conversion", "M"],
            [151, "reverse-words-in-a-string", "Reverse Words in a String", "M"],
            [29, "divide-two-integers", "Divide Two Integers", "M"],
            [137, "single-number-ii", "Single Number II", "M"],
            [204, "count-primes", "Count Primes", "M"],
            [1922, "count-good-numbers", "Count Good Numbers", "M"],
            [68, "text-justification", "Text Justification", "H"],
          ]),
          block("g-window-01", "Google sliding window", "Sliding window", [
            [209, "minimum-size-subarray-sum", "Minimum Size Subarray Sum", "M"],
            [904, "fruit-into-baskets", "Fruit Into Baskets", "M"],
            [1004, "max-consecutive-ones-iii", "Max Consecutive Ones III", "M"],
            [1838, "frequency-of-the-most-frequent-element", "Frequency of the Most Frequent Element", "M"],
          ]),
          weekly(9),
          mock(6, ": DSA, Google style"),
          mock(7, ": system design"),
        ],
      },
      {
        id: "w22",
        title: "Google: binary search, graphs and trees",
        blocks: [
          block("g-bsearch-01", "Google binary search", "Binary search", [
            [34, "find-first-and-last-position-of-element-in-sorted-array", "Find First and Last Position of Element in Sorted Array", "M"],
            [162, "find-peak-element", "Find Peak Element", "M"],
            [540, "single-element-in-a-sorted-array", "Single Element in a Sorted Array", "M"],
            [81, "search-in-rotated-sorted-array-ii", "Search in Rotated Sorted Array II", "M"],
            [240, "search-a-2d-matrix-ii", "Search a 2D Matrix II", "M"],
            [1011, "capacity-to-ship-packages-within-d-days", "Capacity To Ship Packages Within D Days", "M"],
            [410, "split-array-largest-sum", "Split Array Largest Sum", "H"],
          ]),
          block("g-graphs-01", "Google graphs and trees", "Graphs", [
            [547, "number-of-provinces", "Number of Provinces", "M"],
            [399, "evaluate-division", "Evaluate Division", "M"],
            [721, "accounts-merge", "Accounts Merge", "M"],
            [662, "maximum-width-of-binary-tree", "Maximum Width of Binary Tree", "M"],
          ]),
          weekly(10),
          mock(8, ": DSA, Google style"),
          mock(9, ": system design"),
        ],
      },
      {
        id: "w23",
        title: "Google: stacks and monotonic stacks",
        blocks: [
          block("g-stack-01", "Google stacks and monotonic stacks", "Stack", [
            [394, "decode-string", "Decode String", "M"],
            [503, "next-greater-element-ii", "Next Greater Element II", "M"],
            [907, "sum-of-subarray-minimums", "Sum of Subarray Minimums", "M"],
            [735, "asteroid-collision", "Asteroid Collision", "M"],
            [402, "remove-k-digits", "Remove K Digits", "M"],
            [1944, "number-of-visible-people-in-a-queue", "Number of Visible People in a Queue", "H"],
            [32, "longest-valid-parentheses", "Longest Valid Parentheses", "H"],
            [224, "basic-calculator", "Basic Calculator", "H"],
            [85, "maximal-rectangle", "Maximal Rectangle", "H"],
          ]),
          weekly(11),
          mock(10, ": DSA, Google style"),
          mock(11, ": system design"),
        ],
      },
      {
        id: "w24",
        title: "Google: backtracking, DP, heaps, design",
        blocks: [
          block("g-backtrack-01", "Google backtracking", "Backtracking", [
            [22, "generate-parentheses", "Generate Parentheses", "M"],
            [37, "sudoku-solver", "Sudoku Solver", "H"],
          ]),
          block("g-dp-01", "Google dynamic programming", "2-D DP", [
            [799, "champagne-tower", "Champagne Tower", "M"],
            [354, "russian-doll-envelopes", "Russian Doll Envelopes", "H"],
            [44, "wildcard-matching", "Wildcard Matching", "H"],
          ]),
          block("g-heap-01", "Google heaps and random pick", "Heap", [
            [767, "reorganize-string", "Reorganize String", "M"],
            [528, "random-pick-with-weight", "Random Pick with Weight", "M"],
          ]),
          block("g-hard-01", "Google hards: range module, reverse pairs", "Hards", [
            [715, "range-module", "Range Module", "H"],
            [493, "reverse-pairs", "Reverse Pairs", "H"],
          ]),
          weekly(12),
          mock(12, ": DSA, Google style"),
          mock(13, ": DSA + behavioural"),
        ],
      },
    ],
  },
];
