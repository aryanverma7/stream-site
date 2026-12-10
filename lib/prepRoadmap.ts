/**
 * The interview-prep roadmap for /prep, as typed data. Progress is stored by
 * id (`lib/usePrep.ts`), so ids must never change once used: rename a title
 * freely, never an id. `prepRoadmap.test.ts` checks every id is unique.
 *
 * Videos come only from `prepVideos.json`: each one was looked up on YouTube
 * and its id checked (oEmbed gave the real title and channel). A block with no
 * entry there has no videos; never add a guessed video or a YouTube search.
 * Every problem gets NeetCode's solution video from the same file. Company
 * tags are best effort ("frequent"), not a guarantee.
 *
 * Block hours come only from `prepHours.json` (by block id).
 */

import VIDEOS from "./prepVideos.json";
import HOURS from "./prepHours.json";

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

const G = "Google", A = "Amazon", MS = "Microsoft", U = "Uber", AT = "Atlassian", F = "Flipkart", W = "Walmart", AD = "Adobe";

type P = [num: number, slug: string, title: string, difficulty: Difficulty, companies?: string[]];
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
    problems: problems.map(([num, slug, t, difficulty, companies = []]) => {
      const v = FOUND.problems[num];
      return {
        id: `lc-${num}`,
        num,
        slug,
        title: t,
        difficulty,
        pattern: topic,
        companies,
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
const contest = (n: number) => block(`dsa-contest-${String(n).padStart(2, "0")}`, "Two timed LeetCode contests (weekly + biweekly)", "Contests");
const MOCK_WHERE = "(Pramp, interviewing.io or a friend)";
const mock = (n: number, kind: string) => block(`mock-0${n}`, `Mock interview ${n}${kind} ${MOCK_WHERE}`, "Mocks");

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
            [75, "sort-colors", "Sort Colors", "M", [A, MS]],
            [912, "sort-an-array", "Sort an Array", "M", [G, A]],
          ]),
          block("dsa-arrays-01", "Arrays and hashing", "Arrays & hashing", [
            [1, "two-sum", "Two Sum", "E", [G, A, MS, AD]],
            [217, "contains-duplicate", "Contains Duplicate", "E", [A]],
            [242, "valid-anagram", "Valid Anagram", "E", [A, MS]],
            [49, "group-anagrams", "Group Anagrams", "M", [A, U, G]],
            [347, "top-k-frequent-elements", "Top K Frequent Elements", "M", [A, F]],
            [238, "product-of-array-except-self", "Product of Array Except Self", "M", [A, MS, AT]],
            [36, "valid-sudoku", "Valid Sudoku", "M", [U, A]],
            [128, "longest-consecutive-sequence", "Longest Consecutive Sequence", "M", [G, A, W]],
            [560, "subarray-sum-equals-k", "Subarray Sum Equals K", "M", [G, A, MS, F]],
            [380, "insert-delete-getrandom-o1", "Insert Delete GetRandom O(1)", "M", [A, U, G]],
          ]),
          block("dsa-matrix-01", "2D arrays and matrices", "Arrays & hashing", [
            [48, "rotate-image", "Rotate Image", "M", [A, MS]],
            [54, "spiral-matrix", "Spiral Matrix", "M", [MS, G]],
            [73, "set-matrix-zeroes", "Set Matrix Zeroes", "M", [A]],
          ]),
          block("dsa-twoptr-01", "Two pointers", "Two pointers", [
            [125, "valid-palindrome", "Valid Palindrome", "E", [MS, F]],
            [167, "two-sum-ii-input-array-is-sorted", "Two Sum II", "M", [A]],
            [15, "3sum", "3Sum", "M", [A, MS, AD, W]],
            [11, "container-with-most-water", "Container With Most Water", "M", [A, G]],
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
            [121, "best-time-to-buy-and-sell-stock", "Best Time to Buy and Sell Stock", "E", [A, MS, F]],
            [3, "longest-substring-without-repeating-characters", "Longest Substring Without Repeating Characters", "M", [A, G, AD, MS]],
            [424, "longest-repeating-character-replacement", "Longest Repeating Character Replacement", "M", [G]],
            [567, "permutation-in-string", "Permutation in String", "M", [MS]],
          ]),
          block("dsa-stack-01", "Stack", "Stack", [
            [20, "valid-parentheses", "Valid Parentheses", "E", [A, G, MS, AT]],
            [155, "min-stack", "Min Stack", "M", [A, W]],
            [150, "evaluate-reverse-polish-notation", "Evaluate Reverse Polish Notation", "M", [A]],
            [739, "daily-temperatures", "Daily Temperatures", "M", [G, F]],
          ]),
          block("dsa-bsearch-01", "Binary search", "Binary search", [
            [704, "binary-search", "Binary Search", "E"],
            [74, "search-a-2d-matrix", "Search a 2D Matrix", "M", [A, MS]],
            [875, "koko-eating-bananas", "Koko Eating Bananas", "M", [G, F]],
            [153, "find-minimum-in-rotated-sorted-array", "Find Minimum in Rotated Sorted Array", "M", [MS, A]],
            [33, "search-in-rotated-sorted-array", "Search in Rotated Sorted Array", "M", [A, MS, AD, F]],
            [981, "time-based-key-value-store", "Time Based Key-Value Store", "M", [G, AT, U]],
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
            [206, "reverse-linked-list", "Reverse Linked List", "E", [A, MS]],
            [21, "merge-two-sorted-lists", "Merge Two Sorted Lists", "E", [A, AD]],
            [141, "linked-list-cycle", "Linked List Cycle", "E", [A, MS]],
            [143, "reorder-list", "Reorder List", "M", [A, F]],
            [19, "remove-nth-node-from-end-of-list", "Remove Nth Node From End of List", "M", [A]],
            [138, "copy-list-with-random-pointer", "Copy List with Random Pointer", "M", [A, MS]],
            [2, "add-two-numbers", "Add Two Numbers", "M", [A, MS, AD]],
            [287, "find-the-duplicate-number", "Find the Duplicate Number", "M", [A, G]],
            [146, "lru-cache", "LRU Cache", "M", [A, MS, G, U, AT, F, W]],
          ]),
          block("dsa-trees-01", "Trees I: traversal and recursion", "Trees", [
            [226, "invert-binary-tree", "Invert Binary Tree", "E", [G]],
            [104, "maximum-depth-of-binary-tree", "Maximum Depth of Binary Tree", "E", [A]],
            [543, "diameter-of-binary-tree", "Diameter of Binary Tree", "E", [F, G]],
            [110, "balanced-binary-tree", "Balanced Binary Tree", "E", [A]],
            [100, "same-tree", "Same Tree", "E"],
            [572, "subtree-of-another-tree", "Subtree of Another Tree", "E", [A]],
          ]),
          sdBasics("sd-lb-01", "Load balancing"),
        ],
      },
      {
        id: "w04",
        title: "Trees II, tries, heaps",
        blocks: [
          block("dsa-trees-02", "Trees II: BST and BFS", "Trees", [
            [235, "lowest-common-ancestor-of-a-binary-search-tree", "Lowest Common Ancestor of a BST", "M", [A, MS]],
            [102, "binary-tree-level-order-traversal", "Binary Tree Level Order Traversal", "M", [A, MS, F]],
            [199, "binary-tree-right-side-view", "Binary Tree Right Side View", "M", [A, F]],
            [1448, "count-good-nodes-in-binary-tree", "Count Good Nodes in Binary Tree", "M", [MS]],
            [98, "validate-binary-search-tree", "Validate Binary Search Tree", "M", [A, MS, W]],
            [230, "kth-smallest-element-in-a-bst", "Kth Smallest Element in a BST", "M", [A, U]],
            [105, "construct-binary-tree-from-preorder-and-inorder-traversal", "Construct Binary Tree from Preorder and Inorder", "M", [A, MS]],
            [236, "lowest-common-ancestor-of-a-binary-tree", "Lowest Common Ancestor of a Binary Tree", "M", [A, MS, F]],
          ]),
          block("dsa-tries-01", "Tries", "Tries", [
            [208, "implement-trie-prefix-tree", "Implement Trie (Prefix Tree)", "M", [G, A, U]],
            [211, "design-add-and-search-words-data-structure", "Design Add and Search Words Data Structure", "M", [G, A]],
          ]),
          block("dsa-heap-01", "Heap / priority queue", "Heap", [
            [703, "kth-largest-element-in-a-stream", "Kth Largest Element in a Stream", "E", [A]],
            [1046, "last-stone-weight", "Last Stone Weight", "E"],
            [973, "k-closest-points-to-origin", "K Closest Points to Origin", "M", [A, U]],
            [215, "kth-largest-element-in-an-array", "Kth Largest Element in an Array", "M", [A, MS, F, W]],
            [621, "task-scheduler", "Task Scheduler", "M", [A, U]],
            [355, "design-twitter", "Design Twitter", "M", [A]],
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
            [78, "subsets", "Subsets", "M", [A, F]],
            [39, "combination-sum", "Combination Sum", "M", [A, U]],
            [46, "permutations", "Permutations", "M", [MS, G]],
            [90, "subsets-ii", "Subsets II", "M", [A]],
            [40, "combination-sum-ii", "Combination Sum II", "M"],
            [79, "word-search", "Word Search", "M", [A, MS, U]],
            [131, "palindrome-partitioning", "Palindrome Partitioning", "M", [G]],
            [17, "letter-combinations-of-a-phone-number", "Letter Combinations of a Phone Number", "M", [A, U]],
          ]),
          block("dsa-graphs-01", "Graphs I: BFS and DFS on grids", "Graphs", [
            [200, "number-of-islands", "Number of Islands", "M", [A, G, MS, U, F]],
            [133, "clone-graph", "Clone Graph", "M", [G, MS]],
            [695, "max-area-of-island", "Max Area of Island", "M", [A]],
            [417, "pacific-atlantic-water-flow", "Pacific Atlantic Water Flow", "M", [G]],
            [130, "surrounded-regions", "Surrounded Regions", "M", [G]],
            [994, "rotting-oranges", "Rotting Oranges", "M", [A, MS, F]],
          ]),
          sdBasics("sd-cap-01", "CAP theorem and consistency models"),
        ],
      },
      {
        id: "w06",
        title: "Graphs II, 1-D DP",
        blocks: [
          block("dsa-graphs-02", "Graphs II: topo sort, union find, shortest paths, MST", "Graphs", [
            [207, "course-schedule", "Course Schedule", "M", [A, G, U]],
            [210, "course-schedule-ii", "Course Schedule II", "M", [A, G]],
            [684, "redundant-connection", "Redundant Connection", "M", [G]],
            [323, "number-of-connected-components-in-an-undirected-graph", "Number of Connected Components", "M", [G, F]],
            [261, "graph-valid-tree", "Graph Valid Tree", "M", [G]],
            [743, "network-delay-time", "Network Delay Time", "M", [G, A]],
            [787, "cheapest-flights-within-k-stops", "Cheapest Flights Within K Stops", "M", [A, U, F]],
            [1584, "min-cost-to-connect-all-points", "Min Cost to Connect All Points", "M", [A, U]],
          ]),
          block("dsa-dp1-01", "1-D dynamic programming", "1-D DP", [
            [70, "climbing-stairs", "Climbing Stairs", "E", [A, AD]],
            [746, "min-cost-climbing-stairs", "Min Cost Climbing Stairs", "E"],
            [198, "house-robber", "House Robber", "M", [A, G]],
            [213, "house-robber-ii", "House Robber II", "M", [MS]],
            [5, "longest-palindromic-substring", "Longest Palindromic Substring", "M", [A, MS, AD]],
            [647, "palindromic-substrings", "Palindromic Substrings", "M", [F]],
            [91, "decode-ways", "Decode Ways", "M", [G, U]],
            [322, "coin-change", "Coin Change", "M", [A, G, W]],
            [152, "maximum-product-subarray", "Maximum Product Subarray", "M", [A, MS]],
            [139, "word-break", "Word Break", "M", [A, G, F]],
            [300, "longest-increasing-subsequence", "Longest Increasing Subsequence", "M", [MS, G]],
            [416, "partition-equal-subset-sum", "Partition Equal Subset Sum", "M", [F, A]],
          ]),
          sdBasics("sd-queues-01", "Message queues and Kafka"),
        ],
      },
      {
        id: "w07",
        title: "2-D DP, greedy and intervals, bits",
        blocks: [
          block("dsa-dp2-01", "2-D dynamic programming", "2-D DP", [
            [62, "unique-paths", "Unique Paths", "M", [G, A]],
            [1143, "longest-common-subsequence", "Longest Common Subsequence", "M", [A, G]],
            [309, "best-time-to-buy-and-sell-stock-with-cooldown", "Best Time to Buy and Sell Stock with Cooldown", "M"],
            [518, "coin-change-ii", "Coin Change II", "M", [A]],
            [494, "target-sum", "Target Sum", "M", [F, A]],
            [97, "interleaving-string", "Interleaving String", "M"],
            [329, "longest-increasing-path-in-a-matrix", "Longest Increasing Path in a Matrix", "M", [G]],
          ]),
          block("dsa-greedy-01", "Greedy and intervals", "Greedy & intervals", [
            [53, "maximum-subarray", "Maximum Subarray", "M", [A, MS, AD]],
            [55, "jump-game", "Jump Game", "M", [A, F]],
            [45, "jump-game-ii", "Jump Game II", "M", [A]],
            [134, "gas-station", "Gas Station", "M", [A]],
            [846, "hand-of-straights", "Hand of Straights", "M", [G]],
            [435, "non-overlapping-intervals", "Non-overlapping Intervals", "M", [F]],
            [57, "insert-interval", "Insert Interval", "M", [G]],
            [56, "merge-intervals", "Merge Intervals", "M", [G, A, MS, AT, W]],
            [252, "meeting-rooms", "Meeting Rooms", "E", [A]],
            [253, "meeting-rooms-ii", "Meeting Rooms II", "M", [A, G, U, AT]],
          ]),
          block("dsa-bits-01", "Bit manipulation and math", "Bits & math", [
            [136, "single-number", "Single Number", "E", [A]],
            [191, "number-of-1-bits", "Number of 1 Bits", "E"],
            [338, "counting-bits", "Counting Bits", "E"],
            [190, "reverse-bits", "Reverse Bits", "E"],
            [268, "missing-number", "Missing Number", "E", [MS]],
            [371, "sum-of-two-integers", "Sum of Two Integers", "M"],
            [7, "reverse-integer", "Reverse Integer", "M"],
            [202, "happy-number", "Happy Number", "E"],
            [50, "powx-n", "Pow(x, n)", "M", [G, F]],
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
            [42, "trapping-rain-water", "Trapping Rain Water", "H", [A, G, F]],
            [76, "minimum-window-substring", "Minimum Window Substring", "H", [G, U, AT]],
            [239, "sliding-window-maximum", "Sliding Window Maximum", "H", [A, G]],
            [84, "largest-rectangle-in-histogram", "Largest Rectangle in Histogram", "H", [A, G]],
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
            [4, "median-of-two-sorted-arrays", "Median of Two Sorted Arrays", "H", [G, A, MS]],
            [23, "merge-k-sorted-lists", "Merge k Sorted Lists", "H", [A, G, U]],
            [25, "reverse-nodes-in-k-group", "Reverse Nodes in k-Group", "H", [MS, A]],
            [124, "binary-tree-maximum-path-sum", "Binary Tree Maximum Path Sum", "H", [G, A]],
            [297, "serialize-and-deserialize-binary-tree", "Serialize and Deserialize Binary Tree", "H", [A, G, U]],
          ]),
          contest(3),
        ],
      },
      {
        id: "w10",
        title: "Hards: tries, heaps, backtracking, graphs",
        blocks: [
          block("dsa-hard-03", "Hards: tries, heaps, backtracking", "Hards", [
            [212, "word-search-ii", "Word Search II", "H", [A, U, G]],
            [295, "find-median-from-data-stream", "Find Median from Data Stream", "H", [A, G, U]],
            [51, "n-queens", "N-Queens", "H", [A]],
          ]),
          block("dsa-hard-04", "Hards: graphs", "Hards", [
            [127, "word-ladder", "Word Ladder", "H", [A, G, U]],
            [778, "swim-in-rising-water", "Swim in Rising Water", "H", [G]],
            [332, "reconstruct-itinerary", "Reconstruct Itinerary", "H", [G, U]],
          ]),
          contest(4),
        ],
      },
      {
        id: "w11",
        title: "Hards: DP and intervals",
        blocks: [
          block("dsa-hard-05", "Hards: dynamic programming", "Hards", [
            [72, "edit-distance", "Edit Distance", "H", [A, G, MS]],
            [312, "burst-balloons", "Burst Balloons", "H", [G]],
            [10, "regular-expression-matching", "Regular Expression Matching", "H", [G, MS]],
          ]),
          block("dsa-hard-06", "Hards: intervals", "Hards", [
            [1851, "minimum-interval-to-include-each-query", "Minimum Interval to Include Each Query", "H", [G]],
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
];
